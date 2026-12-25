// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What somebody sees of a lead that came in as a reply, for every state it can be in: a call that is due, a check on Ma, or
 * nothing; and after a no nobody calls. Real database, skipped unless CONTENT_IT_DATABASE_URL is local. All data invented.
 */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Kimenet";
const USER = "it-reply-outcomes@example.invalid";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/automations/engine", async (orig) => ({ ...(await orig<object>()), runAutomations: vi.fn(async () => undefined) }));

const STATES = ["open due", "open far", "undated", "recall", "held on a no", "waiting for check", "sync-closed", "person-closed", "won"] as const;
type State = (typeof STATES)[number];
type Result = { calls: number; checks: number };

describe.skipIf(!enabled)("what a reply leaves behind (integration)", () => {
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

  /** A lead in this state, as the import left it. */
  const make = async (state: State) => {
    const company = await db.company.create({ data: { tenantId: 1, name: `${MARK} ${++seq} Kft.` } });
    const person = await db.person.create({ data: { tenantId: 1, firstName: "Elek", lastName: `${MARK} ${seq}` } });
    const contact = await db.contact.create({ data: { tenantId: 1, companyId: company.id, personId: person.id, email: `eset${seq}@example.invalid` } });
    const waiting = state === "waiting for check", held = state === "held on a no";
    const explee = waiting ? { intent: "question", hot: false, saidNo: false }
      : held || state === "sync-closed" ? { intent: "not_interested", hot: true, whyHot: "Érdekel", saidNo: true, hotAt: +ago(30), noAt: +ago(20) }
        : { intent: "hot_lead", hot: true, whyHot: "Érdekel", saidNo: false, hotAt: +ago(30) };
    const closed = { "sync-closed": "lost", "person-closed": "lost", won: "won" }[state as string] ?? null;
    const stage = closed ?? (state === "recall" ? "recall" : waiting ? "new" : "contacting");
    const lead = await db.lead.create({
      data: {
        tenantId: 1, companyId: company.id, contactId: contact.id, assignedToId: userId, subject: `${MARK} ${state}`, sourceApp: "explee", source: "explee",
        threadKey: `app~explee~idem~explee~5~eset${seq}`, status: stage, outcome: closed ?? "open", createdAt: ago(40), closedAt: closed ? ago(10) : null,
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
      await db.interaction.create({ data: { tenantId: 1, leadId: lead.id, type: "email", direction: "inbound", notes: "Nem kérjük", callId: `explee:regi${seq}`, occurredAt: ago(20) } });
      await db.leadProposal.create({ data: { tenantId: 1, leadId: lead.id, toStatus: "lost", reason: "no_need", proposedBy: "explee", externalId: `regi${seq}` } });
    }
    const due = { "open due": ago(1), "held on a no": ago(1), "open far": ahead(30), recall: ahead(90) }[state as string];
    if (due) await db.task.create({ data: { tenantId: 1, leadId: lead.id, assignedToId: userId, title: `${MARK} hívás`, type: "call", status: "created", dueDate: due, setMembership: ["w2_lifecycle"] } });
    return lead.id;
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
  const CALL: Result = { calls: 1, checks: 0 }, CHECK: Result = { calls: 0, checks: 1 }, NOTHING: Result = { calls: 0, checks: 0 };
  const SEEN: Record<State, Result> = {
    "open due": CALL, "open far": NOTHING, undated: NOTHING, recall: NOTHING, "held on a no": CHECK, "waiting for check": CHECK,
    "sync-closed": NOTHING, "person-closed": NOTHING, won: NOTHING,
  };

  it("a lead is a call that is due or a check, never both, and a closed one is neither", async () => {
    const got: Record<string, Result> = {};
    for (const s of STATES) { await wipe(); await make(s); got[s] = await outcome(); }
    expect(got).toEqual(SEEN);
  });

  it("a no holds every open lead: no call stays due, somebody is asked once; a closed one is not asked about", async () => {
    const { proposeLost } = await import("@/lib/leads/proposals");
    const got: Record<string, Result> = {};
    for (const s of STATES) {
      await wipe();
      const leadId = await make(s);
      for (let i = 0; i < 2; i++) await proposeLost({ tenantId: 1, leadId, reason: "no_need", by: "explee", signalId: `uj${seq}` });
      got[s] = await outcome();
    }
    const closed: State[] = ["sync-closed", "person-closed", "won"];
    expect(got).toEqual(Object.fromEntries(STATES.map((s) => [s, closed.includes(s) ? NOTHING : CHECK])));
  });
});
