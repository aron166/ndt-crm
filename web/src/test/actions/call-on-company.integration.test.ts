// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** A call logged on the company or person page shows on their open lead. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Céges hívás";
const EMAIL = "it-ceges-hivas@example.test";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({ ...(await orig<typeof import("@/lib/actor")>()), getActor }));

describe.skipIf(!enabled)("a call logged on a company or person (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let logInteraction: (typeof import("@/app/actions/interactions"))["logInteraction"];
  let companyId: number;
  const mine = { company: { name: MARK } };

  async function clean() {
    await db.interaction.deleteMany({ where: { OR: [mine, { person: { lastName: MARK } }] } });
    await db.lead.deleteMany({ where: mine });
    await db.contact.deleteMany({ where: mine });
    await db.person.deleteMany({ where: { lastName: MARK } });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: EMAIL } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
    ({ logInteraction } = await import("@/app/actions/interactions"));
  });
  beforeEach(async () => {
    await clean();
    const { id } = await db.user.create({ data: { tenantId: 1, name: MARK, email: EMAIL, passwordHash: "x" } });
    getActor.mockResolvedValue({ userId: id, email: null });
    companyId = (await db.company.create({ data: { tenantId: 1, name: MARK } })).id;
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  /** One person at the company, with a lead of their own. */
  async function lead(over: { outcome?: string; status?: string; sourceApp?: string } = {}) {
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Anna", lastName: MARK } });
    const contact = await db.contact.create({ data: { tenantId: 1, companyId, personId: person.id } });
    const { id } = await db.lead.create({ data: { tenantId: 1, companyId, contactId: contact.id, status: "contacting", ...over } });
    return { id, personId: person.id };
  }
  async function log(on: { companyId?: number; personId?: number }, type = "call", at = new Date()) {
    const f = new FormData();
    f.set("type", type); f.set("notes", "Beszéltünk"); f.set("occurredAt", at.toISOString());
    for (const [k, v] of Object.entries(on)) f.set(k, String(v));
    expect(await logInteraction(f)).toEqual({ success: true });
    return (await db.interaction.findFirstOrThrow({ where: { notes: "Beszéltünk", OR: [mine, { person: { lastName: MARK } }] }, orderBy: { id: "desc" } })).leadId;
  }

  it("goes on the only open lead, from either page", async () => {
    const a = await lead();
    await lead({ outcome: "lost" });
    expect(await log({ companyId })).toBe(a.id);
    expect(await log({ personId: a.personId })).toBe(a.id);
  });
  it("with two open leads it goes on the called person's, and on none when nobody was named", async () => {
    await lead();
    const b = await lead();
    expect(await log({ companyId, personId: b.personId })).toBe(b.id);
    expect(await log({ companyId })).toBeNull();
  });
  it("a call to somebody without a lead is not put on a colleague's; a lead with nobody on it still gets it", async () => {
    const colleague = await lead();
    const { id: other } = await db.person.create({ data: { tenantId: 1, firstName: "Béla", lastName: MARK } });
    expect(await log({ companyId, personId: other })).toBeNull();
    await db.lead.update({ where: { id: colleague.id }, data: { contactId: null, people: { deleteMany: {} } } });
    expect(await log({ companyId, personId: other })).toBe(colleague.id);
  });
  it("stays on the company when there is no open lead, and a note is not a call", async () => {
    await lead({ outcome: "lost" });
    expect(await log({ companyId })).toBeNull();
    await lead();
    expect(await log({ companyId }, "note")).toBeNull();
  });
  it("a note written on an opportunity stays with it, and only an opportunity of this business takes one", async () => {
    const a = await lead();
    await lead();
    const f = new FormData();
    for (const [k, v] of Object.entries({ type: "note", notes: "Tervek jönnek", occurredAt: new Date().toISOString(), companyId, leadId: a.id })) f.set(k, String(v));
    expect(await logInteraction(f)).toEqual({ success: true });
    expect((await db.interaction.findMany({ where: mine })).map((i) => [i.type, i.leadId])).toEqual([["note", a.id]]);
    const elsewhere = (await db.tenant.create({ data: { name: MARK, slug: `it-note-${Date.now()}` } })).id;
    const theirs = await db.lead.create({ data: { tenantId: elsewhere, subject: MARK, status: "new" } });
    f.set("leadId", String(theirs.id));
    expect(await logInteraction(f)).toEqual({ error: "Opportunity not found" });
    await db.lead.delete({ where: { id: theirs.id } });
    await db.tenant.delete({ where: { id: elsewhere } });
    expect(await db.interaction.count({ where: mine })).toBe(1);
  });
  it("a reply nobody checked keeps waiting, and a call from before the lead came in is not the lead's", async () => {
    const { findHeldReplies } = await import("@/lib/leads/reply-check");
    const reply = await lead({ status: "new", sourceApp: "explee" });
    expect(await findHeldReplies(db, 1, reply.id)).toHaveLength(1);
    expect(await log({ companyId })).toBeNull();
    expect(await findHeldReplies(db, 1, reply.id)).toHaveLength(1);
    await db.lead.update({ where: { id: reply.id }, data: { status: "contacting" } });
    expect(await log({ companyId }, "call", new Date(Date.now() - 3 * 86_400_000))).toBeNull();
    expect(await log({ companyId })).toBe(reply.id);
  });
});
