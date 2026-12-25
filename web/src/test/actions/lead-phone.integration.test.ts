// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** Every list and page dials the number that came with the lead. Skipped unless CONTENT_IT_DATABASE_URL is local. */
const CONNECTION = process.env.CONTENT_IT_DATABASE_URL;
const enabled = Boolean(CONNECTION && (CONNECTION.includes("127.0.0.1") || CONNECTION.includes("localhost")));
const MARK = "IT Telefonszám";
const MAIL = "it-telefonszam@example.test";
const [FIRST, SECOND, FIXED] = ["+36301111111", "+36302222222", "+36303333333"];

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: vi.fn() })); // the audit rows are written after the answer
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/actor", async (orig) => ({ ...(await orig<typeof import("@/lib/actor")>()), getActor, requireCrmUser: async () => null }));

describe.skipIf(!enabled)("the number a lead is dialled on (integration)", () => {
  let db: (typeof import("@/lib/db"))["db"];
  let userId: number;
  const mine = { company: { name: MARK } };

  async function clean() {
    await db.lead.deleteMany({ where: mine });
    await db.contact.deleteMany({ where: mine });
    await db.appEvent.deleteMany({ where: { OR: [{ sourceApp: "it-telefonszam" }, { sourceApp: "explee", payload: { path: ["contact_email"], equals: MAIL } }] } });
    await db.person.deleteMany({ where: { email: MAIL } });
    await db.company.deleteMany({ where: { name: MARK } });
    await db.user.deleteMany({ where: { email: `crm-${MAIL}` } });
  }
  beforeAll(async () => {
    process.env.DATABASE_URL = CONNECTION;
    ({ db } = await import("@/lib/db"));
  });
  beforeEach(async () => {
    await clean();
    userId = (await db.user.create({ data: { tenantId: 1, name: MARK, email: `crm-${MAIL}`, passwordHash: "x" } })).id;
    getActor.mockResolvedValue({ userId, email: null });
  });
  afterAll(async () => { await clean(); await db.$disconnect(); });

  /** One form post, as the website sends it. */
  async function post(phone: string, appSlug = "it-telefonszam"): Promise<number> {
    const { ingestLead } = await import("@/lib/leads/ingest");
    const { leadIntakeSchema } = await import("@/lib/leads/schema");
    const input = leadIntakeSchema.parse({ company_name: MARK, contact_name: "Teszt Elek", contact_email: MAIL, contact_phone: phone, source: "web_form" });
    const { leadId } = await db.$transaction((tx) => ingestLead(input, { tenantId: 1, appSlug }, tx));
    await db.lead.update({ where: { id: leadId }, data: { assignedToId: userId } });
    return leadId;
  }
  /** The numbers on the call list and on the drive screen. */
  async function dialled(id: number) {
    const { getQueueRows } = await import("@/app/(app)/leads/queue/queue-data");
    const { getDriveQueue } = await import("@/lib/leads/drive");
    return [(await getQueueRows(userId, 1)).find((r) => r.id === id)?.phone, (await getDriveQueue(1, 1000)).find((r) => r.id === id)?.phone];
  }

  it("a second form with the right number is dialled on that number", async () => {
    const first = await post(FIRST);
    const second = await post(SECOND);
    expect(await dialled(first)).toEqual([FIRST, FIRST]);
    expect(await dialled(second)).toEqual([SECOND, SECOND]);
  });

  it("a number corrected on the person page reaches the person's open leads, and only when it changed", async () => {
    const { updatePerson } = await import("@/app/actions/persons");
    const id = await post(FIRST);
    const again = await post(SECOND);
    const person = await db.person.findFirstOrThrow({ where: { email: MAIL } });
    expect(await updatePerson(person.id, { firstName: "Elek", phone: FIRST })).toEqual({ success: true });
    expect(await dialled(again)).toEqual([SECOND, SECOND]);
    expect(await updatePerson(person.id, { phone: FIXED })).toEqual({ success: true });
    expect(await dialled(id)).toEqual([FIXED, FIXED]);
    expect(await dialled(again)).toEqual([FIXED, FIXED]);
    // What the form sent is kept as it was sent.
    expect((await db.lead.findUniqueOrThrow({ where: { id: again } })).customFields).toMatchObject({ contact_phone: SECOND });
  });

  it("a number Explee looked up comes after the one we knew", async () => {
    await post(FIRST);
    const id = await post(SECOND, "explee");
    // The drive screen has no call for it yet.
    expect((await dialled(id))[0]).toBe(FIRST);
  });
});
