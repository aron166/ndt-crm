// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What a new clear reply leaves behind, for every state (and pair of states) of the leads that have the address.
 * Hot: somebody is told, once. No: nobody calls. Real database, skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Kimenet";
const USER = "it-reply-outcomes@example.invalid";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));
vi.mock("@/lib/tenant-settings", async (orig) => ({ ...(await orig<object>()), setTenantSettings: vi.fn() }));
vi.mock("@/lib/integrations/explee", async (orig) => ({ ...(await orig<object>()), getExpleeCreds: async () => ({ apiKey: "test", projectId: 71 }) }));

const STATES = ["open due", "open far", "undated", "recall", "held on a no", "waiting for check", "sync-closed", "person-closed", "won"] as const;
type State = (typeof STATES)[number];
type Result = { calls: number; checks: number };

describe.skipIf(!enabled)("what a clear reply leaves behind (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let userId = 0, seq = 0;
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY);
  const ahead = (days: number) => new Date(Date.now() + days * DAY);

  const wipe = async () => {
    const leads = { OR: [{ subject: { startsWith: MARK } }, { company: { name: { startsWith: MARK } } }] };
    const ids = (await db.lead.findMany({ where: leads, select: { id: true } })).map((l) => l.id);
    const mine = { leadId: { in: ids } };
    await db.task.deleteMany({ where: mine });
    await db.interaction.deleteMany({ where: mine });
    await db.leadStatusHistory.deleteMany({ where: mine });
    await db.lead.deleteMany({ where: { id: { in: ids } } });
    await db.contact.deleteMany({ where: { company: { name: { startsWith: MARK } } } });
    await db.person.deleteMany({ where: { lastName: { startsWith: MARK } } });
    await db.company.deleteMany({ where: { name: { startsWith: MARK } } });
  };
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    await wipe();
    await db.user.deleteMany({ where: { email: USER } });
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: USER, passwordHash: "x" } })).id;
  });
  beforeEach(wipe);
  afterAll(async () => { await wipe(); await db.user.deleteMany({ where: { email: USER } }); await db.$disconnect(); });

  /** A lead in this state. The thread's own one carries its Explee key; the others only the address. */
  const make = async (state: State, email: string, key: string | null) => {
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} ${++seq} Kft.` } });
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Elek", lastName: `${MARK} ${seq}` } });
    const contact = await db.contact.create({ data: { tenantId: 1, companyId: company.id, personId: person.id, email } });
    const waiting = state === "waiting for check", held = state === "held on a no";
    const explee = waiting ? { intent: "question", hot: false, saidNo: false }
      : held || state === "sync-closed" ? { intent: "not_interested", hot: true, whyHot: "Érdekel", saidNo: true, hotAt: +ago(30), noAt: +ago(20) }
        : { intent: "hot_lead", hot: true, whyHot: "Érdekel", saidNo: false, hotAt: +ago(30) };
    const closed = { "sync-closed": "lost", "person-closed": "lost", won: "won" }[state as string] ?? null;
    const stage = closed ?? (state === "recall" ? "recall" : waiting ? "new" : "contacting");
    const lead = await db.lead.create({
      data: {
        tenantId: 1, companyId: company.id, contactId: contact.id, assignedToId: userId, subject: `${MARK} ${state}`, sourceApp: "explee", source: "explee",
        threadKey: key ? `app~explee~idem~explee~5~${key}` : null, status: stage, outcome: closed ?? "open", createdAt: ago(40), closedAt: closed ? ago(10) : null,
        ...(closed === "lost" ? { lostReason: "no_need" } : {}), ...(state === "recall" ? { recallDate: ahead(90), recallReason: "timing", nextAction: "Visszahívás", nextDue: ahead(90) } : {}),
        customFields: { explee },
      },
    });
    const row = (event: string, toStatus: string, by: object, days: number) => db.leadStatusHistory.create({ data: { tenantId: 1, leadId: lead.id, toStatus, event, at: ago(days), ...by } });
    if (!waiting) {
      await row("lead_created", "new", {}, 39);
      if (state !== "sync-closed") await row("attempt_1", "contacting", { actorUserId: userId }, 35);
    }
    if (state === "sync-closed") await row("lead_lost", "lost", { actorAgentId: "explee" }, 10);
    if (state === "person-closed") await row("lead_lost", "lost", { actorUserId: userId }, 10);
    if (state === "won") await row("order_won", "won", { actorUserId: userId }, 10);
    if (held) {
      // Read by a sync a moment ago, written three weeks ago: what counts is when they wrote it.
      await db.interaction.create({ data: { tenantId: 1, leadId: lead.id, type: "email", direction: "inbound", notes: "Nem kérjük", callId: `explee:regi${seq}`, occurredAt: ago(20) } });
      await db.leadProposal.create({ data: { tenantId: 1, leadId: lead.id, toStatus: "lost", reason: "no_need", proposedBy: "explee", externalId: `regi${seq}` } });
    }
    const due = { "open due": ago(1), "held on a no": ago(1), "open far": ahead(30), recall: ahead(90) }[state as string];
    if (due) await db.task.create({ data: { tenantId: 1, leadId: lead.id, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate: due, setMembership: ["w2_lifecycle"] } });
    return lead.id;
  };

  const sync = async (key: string, email: string, intent: string) => {
    const { syncExplee } = await import("@/lib/leads/explee-sync");
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
    const id = { person_id: key, campaign_id: 5 };
    const f = async (input: URL | string) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith("/autogtm/campaigns")) return json({ campaigns: [{ id: 5, name: MARK }] });
      if (u.pathname.endsWith("/hot-leads")) return json({ leads: intent === "hot_lead" ? [{ ...id, why_hot: "Mégis érdekel" }] : [], has_more: false });
      if (u.pathname.endsWith("/71/inbox")) return json({ contacts: u.searchParams.get("tab") === "need_reply" ? [{ ...id, latest_intent: intent, reply_count: 1, latest_reply_at: new Date().toISOString() }] : [], has_more: false });
      return json({ latest_intent: intent, can_reply: true, lead: { name: `Elek ${MARK}`, email, company_name: `${MARK} új ${key} Kft.` }, messages: [{ id: `${key}-1`, type: "reply", body_text: "Válasz", intent, ts: ago(0.01).toISOString() }] });
    };
    expect(await syncExplee(1, f as typeof fetch, true)).toMatchObject({ errors: 0 });
  };

  /** Calls somebody sees by the first-call deadline, and checks on Ma, over every lead of the test. */
  const outcome = async (): Promise<Result> => {
    const { findDoNotCall } = await import("@/lib/leads/do-not-call");
    const { slaDeadline } = await import("@/lib/leads/lifecycle");
    const leads = (await db.lead.findMany({ where: { tenantId: 1, OR: [{ subject: { startsWith: MARK } }, { company: { name: { startsWith: MARK } } }] }, select: { id: true, outcome: true } }));
    const held = new Set(await findDoNotCall(1));
    const open = leads.filter((l) => l.outcome === "open").map((l) => l.id);
    const calls = await db.task.count({ where: { leadId: { in: leads.map((l) => l.id).filter((id) => !held.has(id)) }, type: "call", status: { in: ["created", "in_progress"] }, dueDate: { lte: slaDeadline(new Date()) } } });
    return { calls, checks: open.filter((id) => held.has(id)).length };
  };
  /** Open leads that are not waiting for a person's decision. */
  const callable = async () => {
    const { findDoNotCall } = await import("@/lib/leads/do-not-call");
    const held = new Set(await findDoNotCall(1));
    return (await db.lead.findMany({ where: { tenantId: 1, outcome: "open", OR: [{ subject: { startsWith: MARK } }, { company: { name: { startsWith: MARK } } }] }, select: { id: true } })).filter((l) => !held.has(l.id)).length;
  };

  // The first lead of a case is the thread's own ("own") or known by the address alone ("address").
  const CASES: { name: string; own: boolean; states: State[] }[] = [
    { name: "none", own: false, states: [] },
    ...[true, false].flatMap((own) => STATES.flatMap((a) => [[a], ...STATES.map((b) => [a, b])].map((states) => ({ name: `${own ? "own" : "address"}: ${states.join(" + ")}`, own, states: states as State[] })))),
  ];
  const run = async (intent: string, after: () => Promise<unknown>) => {
    const got: Record<string, unknown> = {};
    for (const c of CASES) {
      await wipe();
      const key = `eset${++seq}`, email = `${key}@example.invalid`;
      for (const [i, s] of c.states.entries()) await make(s, email, c.own && i === 0 ? key : null);
      await sync(key, email, intent);
      const once = await after();
      await sync(key, email, intent); // the same reply again changes nothing
      expect([c.name, await after()]).toEqual([c.name, once]);
      got[c.name] = once;
    }
    return got;
  };

  const HAS_CALL: State[] = ["open due", "held on a no"];
  /** One call, or one check. */
  const expected = ({ states }: { states: State[] }): Result => {
    const n = (s: State[]) => states.filter((x) => s.includes(x)).length;
    // A person closed it, or they bought: that stands, and the owner still gets the call.
    // Two leads that each had their own call already keep it: other people's work is not cancelled.
    const calls = Math.max(1, n(HAS_CALL));
    return { calls, checks: 0 };
  };

  it("a new hot reply: one call due now, or one check, never none", async () => {
    const got = await run("hot_lead", outcome) as Record<string, Result>;
    if (process.env.OUTCOMES_FILE) (await import("node:fs")).writeFileSync(`${process.env.OUTCOMES_FILE}-hot.json`, JSON.stringify(got));
    // A lead still waiting for its first check stays on Ma beside a call on another lead, unless it is the one that is called.
    const waits = (c: (typeof CASES)[number]) => {
      const waiting = c.states.filter((s) => s === "waiting for check").length;
      const called = c.states.some((s) => HAS_CALL.includes(s)) ? "due"
        : c.own && c.states[0] === "waiting for check" ? "waiting"
          : c.states.some((s) => ["open far", "undated", "recall"].includes(s)) ? "open" : waiting ? "waiting" : "none";
      return waiting - (called === "waiting" ? 1 : 0);
    };
    expect(got).toEqual(Object.fromEntries(CASES.map((c) => [c.name, { ...expected(c), checks: waits(c) }])));
  }, 170_000);

  it("a new no: no open lead with the address stays callable", async () => {
    const got = await run("not_interested", callable);
    if (process.env.OUTCOMES_FILE) (await import("node:fs")).writeFileSync(`${process.env.OUTCOMES_FILE}-no.json`, JSON.stringify(got));
    expect(got).toEqual(Object.fromEntries(CASES.map((c) => [c.name, 0])));
  }, 170_000);
});
