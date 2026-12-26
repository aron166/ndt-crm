import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Client } from "pg";

// A break-in: business 1 has one row in every table, all with the same id. An admin of business 2 calls every server
// action with that id in every shape. Nothing of business 1 may change or come back. The same calls by business 1's own
// admin do change and read things, which proves that the calls get through at all.
const url = process.env.CAMPAIGNS_IT_DATABASE_URL;
const ID = 770001;
const MARK = "SECRETONE";
const who = vi.hoisted(() => ({ email: "" }));

vi.unmock("@/lib/access/current");
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/supabase/claims", () => ({ sessionClaims: async () => ({ sub: "s", email: who.email }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "1" }), set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("next/navigation", () => ({ redirect: () => { throw new Error("redirect"); }, notFound: () => { throw new Error("not found"); } }));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: (f: () => unknown) => { void Promise.resolve().then(f).catch(() => {}); } }));

const FILES = readdirSync("src/app/actions").filter((f) => f.endsWith(".ts") && !f.includes(".test."));
const SLUG = `${MARK.toLowerCase()}-campaign`;
const IDS = "id companyId personId contactId leadId dealId quoteId taskId itemId versionId campaignId memberId stepId pipelineId stageId tagId userId assignedToId senderUserId viewId audienceViewId draftId runId proposalId ruleId interactionId checkId entityId taggableId parentTaskId fieldId"
  .split(" ").reduce<Record<string, unknown>>((o, k) => ({ ...o, [k]: ID }), {});
const OBJ = {
  ...IDS, ids: [ID], leadIds: [ID], companyIds: [ID], name: "Changed", title: "Changed", label: "Changed", firstName: "Changed", lastName: "Changed", body: "Changed", subject: "Changed",
  notes: "Changed", note: "Changed", description: "Changed", type: "call", outcome: "no_answer", status: "done", slug: SLUG, campaign: SLUG, entityType: "company", taggableType: "company",
  dueDate: "2027-01-05", occurredAt: "2026-12-01T10:00:00Z", date: "2027-01-05", value: 5, color: "#112233", key: "changed", email: "changed@x.test", phone: "+36301234567",
};
const form = () => { const f = new FormData(); for (const [k, v] of Object.entries(OBJ)) f.set(k, String(v)); return f; };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
const shapes = (): unknown[][] => [
  [], [ID], [ID, ID], [ID, OBJ], [ID, "Changed"], [ID, "no_answer"], [ID, "won"], [ID, true], [ID, ID, OBJ], [ID, [ID]], [ID, new Date("2027-01-05")], [ID, null], [OBJ], [[ID]], [[ID], OBJ], [[OBJ]],
  [form()], [ID, form()], [SLUG], [SLUG, ID], [SLUG, OBJ], [SLUG, [ID]], ["company", ID], ["company", ID, "Changed"], ["company", [ID]], ["lead", ID], ["SECRET"], [ID, "Changed", "Changed"], [ID, "accept", {}],
  // A job and the yes to an offer: each needs its own words before it gets as far as the row.
  [ID, { do: "done" }], [ID, { do: "note", note: "Changed" }], [ID, { do: "date", due: "2027-01-05" }], [ID, { do: "owner", userId: ID }], [ID, { do: "invoice", number: "X-1" }], [ID, { do: "paid" }], [ID, { do: "undo" }], [ID, { do: "cancel", reason: "Changed" }],
  [ID, { via: "email", note: "Changed" }], [ID, { signerName: "Changed", doneScope: "Changed", signature: PNG }],
];

describe.skipIf(!url)("every server action, called from another business", () => {
  const c = new Client({ connectionString: url });
  let tables: { name: string; tenant: boolean }[] = [];
  let seedSql: string[] = [];
  const seen: string[] = [];
  let owner: string[] = [];

  /** One insert per table: every link points at ID, every text carries the mark. */
  async function buildSeed() {
    const cols = (await c.query(`
      SELECT t.table_name AS t, c.column_name AS c, c.data_type AS d, c.is_nullable = 'YES' AS nullable, c.column_default AS def, c.character_maximum_length AS max,
        EXISTS (SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.table_constraints x USING (constraint_name, table_name)
                WHERE x.constraint_type = 'FOREIGN KEY' AND k.table_name = t.table_name AND k.column_name = c.column_name) AS fk
      FROM information_schema.tables t JOIN information_schema.columns c USING (table_schema, table_name)
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND t.table_name NOT IN ('_prisma_migrations', 'tenants', 'hu_settlements') ORDER BY 1`)).rows;
    const fixed: Record<string, string> = {
      "suppressions.domain": "null", "suppressions.email": `'${MARK.toLowerCase()}@x.test'`, "users.email": "'one@x.test'", "campaigns.slug": `'${SLUG}'`, "campaigns.kind": "'cold_call'",
      "campaign_steps.channel": "'call'", "campaign_events.outcome": "'no_answer'", "lead_documents.kind": "'order'", "lead_events.kind": "'created'", "patch_test_marks.state": "'ok'",
      "assistant_calls.purpose": "'explain'", "content_items.outreach_campaign": "null", "memberships.role": "'admin'", "users.role": "'admin'", "companies.deleted_at": "null", "leads.outcome": "'open'",
      "taggings.taggable_type": "'company'", "saved_views.entity": "'company'", "content_items.internal": "false", "opportunity_people.roles": "'{asked}'",
      "quotes.template": "'demo'", "works.quote_id": "null", "works.kind": "'service'", "works.accepted_via": "'before'", "works.next_due": "now()", "work_events.event": "'accepted'",
    };
    const byTable = Map.groupBy(cols, (x) => x.t as string);
    tables = [...byTable].map(([name, cs]) => ({ name, tenant: cs.some((x) => x.c === "tenant_id") }));
    seedSql = [...byTable].map(([t, cs]) => {
      const put = cs.flatMap((x) => {
        const f = fixed[`${t}.${x.c}`];
        if (f) return [[x.c, f]];
        if (x.c === "tenant_id") return [[x.c, "1"]];
        if (/^(integer|bigint)$/.test(x.d) && (x.c === "id" || x.fk || /_id$/.test(x.c)) && !/^(converted_|parent_|superseded|prev)/.test(x.c)) return [[x.c, String(ID)]];
        const words = /^(name|title|email|subject|body|notes|note|description|label|first_name|last_name|summary|message)$/.test(x.c) && /char|text/.test(x.d);
        if (!words && (x.nullable || x.def)) return [];
        if (x.d === "uuid") return [[x.c, "gen_random_uuid()"]];
        if (/char|text/.test(x.d)) return [[x.c, `left('${MARK} ${t}', ${x.max ?? 200})`]];
        if (/json/.test(x.d)) return [[x.c, "'{}'"]];
        if (/time|date/.test(x.d)) return [[x.c, "now()"]];
        if (x.d === "boolean") return [[x.c, "false"]];
        if (x.d === "ARRAY") return [[x.c, "'{}'"]];
        return [[x.c, "1"]];
      });
      return `INSERT INTO "${t}" (${put.map((p) => `"${p[0]}"`).join(", ")}) VALUES (${put.map((p) => p[1]).join(", ")})`;
    });
  }
  async function seed() {
    await c.query("SET session_replication_role = replica"); // no triggers and no order of links while the rows go in
    await c.query(`TRUNCATE ${tables.map((t) => `"${t.name}"`).join(", ")} CASCADE`);
    for (const q of seedSql) await c.query(q).catch((e: Error) => { throw new Error(`${e.message}\n${q}`); });
    await c.query(`INSERT INTO tenants (id, name, slug) VALUES (2, 'Second', 'second-break-in') ON CONFLICT DO NOTHING`);
    await c.query(`UPDATE tenants SET settings = '{"outreachFooter": "${MARK}"}' WHERE id = 1`);
    await c.query(`INSERT INTO users (id, tenant_id, name, email, password_hash, role) VALUES (5, 2, 'Two', 'two@x.test', 'x', 'admin')`);
    await c.query(`INSERT INTO memberships (tenant_id, user_id, role) VALUES (2, 5, 'admin')`);
    await c.query(`INSERT INTO users (id, tenant_id, name, email, password_hash) VALUES (6, 1, 'Three', 'member@x.test', 'x')`);
    await c.query(`INSERT INTO memberships (tenant_id, user_id, role) VALUES (1, 6, 'member')`);
    await c.query("SET session_replication_role = origin");
  }
  /** Everything that belongs to business 1, as one text per table. */
  async function state() {
    const q = tables.map((t) => `SELECT '${t.name}' AS t, coalesce(string_agg(to_jsonb(x)::text, '|' ORDER BY to_jsonb(x)::text), '') AS v FROM "${t.name}" x WHERE ${t.tenant ? "tenant_id = 1" : `x::text LIKE '%${ID}%'`}`);
    q.push(`SELECT 'tenants', to_jsonb(x)::text FROM tenants x WHERE id = 1`);
    return new Map((await c.query(q.join(" UNION ALL "))).rows.map((r) => [r.t as string, r.v as string]));
  }
  const settle = () => new Promise((r) => setTimeout(r, 15)); // the audit row is written after the answer

  async function attack(email: string, onlyFirst = false) {
    who.email = email;
    const changed: string[] = [], read: string[] = [];
    let before = await state();
    for (const file of FILES) {
      const mod = (await import(/* @vite-ignore */ `${process.cwd()}/src/app/actions/${file}`)) as Record<string, unknown>;
      for (const [name, fn] of Object.entries(mod)) {
        if (typeof fn !== "function") continue;
        for (const args of shapes()) {
          const out = await Promise.resolve().then(() => fn(...args)).then((v) => JSON.stringify(v) ?? "", () => "");
          if (out.includes(MARK) && !read.includes(name)) read.push(name);
        }
        if (!onlyFirst) seen.push(name);
        await settle();
        const now = await state();
        const diff = [...now].filter(([t, v]) => before.get(t) !== v).map(([t]) => t);
        if (diff.length) { changed.push(`${name}: ${diff.join(", ")}`); await seed(); before = await state(); }
      }
    }
    return { changed, read };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    vi.stubGlobal("fetch", async () => { throw new Error("no network in this test"); });
    for (const k of ["error", "warn", "log"] as const) vi.spyOn(console, k).mockImplementation(() => {}); // thousands of refused calls
    await c.connect();
    await buildSeed();
    await seed();
  });
  afterAll(async () => { await (await import("@/lib/db")).db.$disconnect(); await c.end(); vi.unstubAllGlobals(); });

  it("changes nothing of business 1 and reads nothing of it", { timeout: 170_000 }, async () => {
    const { changed, read } = await attack("two@x.test");
    expect({ changed, read }).toEqual({ changed: [], read: [] });
    // Every action there is was tried, none skipped.
    const exported = FILES.flatMap((f) => [...readFileSync(`src/app/actions/${f}`, "utf8").matchAll(/^export (?:async function|const) (\w+)/gm)].map((m) => m[1]));
    expect([...seen].sort()).toEqual(exported.sort());
  });

  it("the same calls by business 1's own admin do get through", { timeout: 170_000 }, async () => {
    const { changed, read } = await attack("one@x.test", true);
    if (process.env.BREAK_IN_LOG) writeFileSync(process.env.BREAK_IN_LOG, `${changed.length} changed\n${changed.join("\n")}\n${read.length} read: ${read.join(" ")}\nnever got through: ${seen.filter((n) => !read.includes(n) && !changed.some((x) => x.startsWith(`${n}:`))).join(" ")}`);
    expect(changed.length).toBeGreaterThan(40);
    expect(read.length).toBeGreaterThan(15);
    owner = changed.map((x) => x.split(":")[0]);
  });

  it("an employee does the daily work, but deletes, exports and sets up nothing", { timeout: 170_000 }, async () => {
    const mine = (await attack("member@x.test", true)).changed.map((x) => x.split(":")[0]);
    expect(owner.filter((n) => !mine.includes(n)).sort()).toEqual([
      "createLeadStatus", "deleteAutomation", "deleteCompany", "deleteConversation", "deleteDraftOfferAction", "deletePerson",
      "exportCampaignCsvAction", "markExportedAction", "removeOwnField", "revokeAppApiKey", "saveSenderPhone", "toggleAutomation", "upsertLeadStatus",
    ]); // deleteConversation and saveSenderPhone: only of someone else, their own works
    expect(mine).toEqual(expect.arrayContaining(["createLead", "logLeadCall", "updateCompany", "completeTask"]));
  });
});
