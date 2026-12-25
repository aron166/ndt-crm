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
    expect(await updatePerson(person.id, { firstName: "Elemér", phone: FIRST })).toEqual({ success: true });
    expect(await dialled(again)).toEqual([SECOND, SECOND]);
    expect(await updatePerson(person.id, { phone: FIXED })).toEqual({ success: true });
    expect(await dialled(id)).toEqual([FIXED, FIXED]);
    expect(await dialled(again)).toEqual([FIXED, FIXED]);
    // What the form sent is kept as it was sent.
    expect((await db.lead.findUniqueOrThrow({ where: { id: again } })).customFields).toMatchObject({ contact_phone: SECOND });
  });

  it("Hívások dials the number of the person's newest lead too, and the known one when there is no lead", async () => {
    const { getCallQueue } = await import("@/app/actions/outreach");
    const onCard = async () => (await getCallQueue()).find((c) => c.name === MARK)?.contacts[0]?.phone;
    await post(FIRST);
    await db.company.updateMany({ where: { name: MARK }, data: { pipelineStatus: "1" } });
    expect(await onCard()).toBe(FIRST);
    await post(SECOND);
    expect(await onCard()).toBe(SECOND);
    await db.lead.deleteMany({ where: mine });
    expect(await onCard()).toBe(FIRST);
  });

  it("a number Explee looked up comes after the one we knew", async () => {
    await post(FIRST);
    const id = await post(SECOND, "explee");
    // The drive screen has no call for it yet.
    expect((await dialled(id))[0]).toBe(FIRST);
  });

  describe("a correction always reaches the lead", () => {
    const personId = async () => (await db.person.findFirstOrThrow({ where: { email: MAIL } })).id;
    const fields = async (id: number) => (await db.lead.findUniqueOrThrow({ where: { id } })).customFields as Record<string, unknown>;
    const update = async (data: { phone?: string; firstName?: string }) => (await import("@/app/actions/persons")).updatePerson(await personId(), data);

    it("also when the person has the right number already and only the lead dials the wrong one", async () => {
      await post(FIRST);
      const id = await post(SECOND);
      expect(await update({ phone: FIRST })).toEqual({ success: true });
      expect(await dialled(id)).toEqual([FIRST, FIRST]);
    });

    it("also when the lead was closed for its wrong number and is opened again later", async () => {
      const id = await post(FIRST);
      await db.lead.update({ where: { id }, data: { status: "lost", outcome: "lost", lostReason: "invalid_contact" } });
      expect(await update({ phone: FIXED })).toEqual({ success: true });
      await db.lead.update({ where: { id }, data: { status: "new", outcome: "open", lostReason: null } });
      expect((await dialled(id))[0]).toBe(FIXED);
    });

    it("person and leads change together or not at all", async () => {
      const id = await post(FIRST);
      const other = await db.lead.create({ data: { tenantId: 1, companyId: (await db.lead.findUniqueOrThrow({ where: { id } })).companyId, status: "new" } });
      await db.$executeRawUnsafe(`CREATE FUNCTION it_phone_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = ${id} THEN RAISE EXCEPTION 'refused by the test'; END IF; RETURN NEW; END $$`);
      await db.$executeRawUnsafe(`CREATE TRIGGER it_phone_refuse BEFORE UPDATE ON leads FOR EACH ROW EXECUTE FUNCTION it_phone_refuse()`);
      try { await expect(update({ phone: FIXED })).rejects.toThrow(); }
      finally {
        await db.$executeRawUnsafe(`DROP TRIGGER it_phone_refuse ON leads`);
        await db.$executeRawUnsafe(`DROP FUNCTION it_phone_refuse()`);
      }
      expect(await db.person.findFirstOrThrow({ where: { email: MAIL } })).toMatchObject({ phone: FIRST });
      expect(await update({ phone: FIXED })).toEqual({ success: true });
      expect(await fields(id)).toMatchObject({ corrected_phone: FIXED });
      expect(await db.lead.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ customFields: null });
    });

    it("a cleared number is not dialled as our correction any more", async () => {
      const id = await post(FIRST);
      await update({ phone: FIXED });
      expect(await update({ phone: "" })).toEqual({ success: true });
      expect(await db.person.findFirstOrThrow({ where: { email: MAIL } })).toMatchObject({ phone: null });
      expect(await fields(id)).not.toHaveProperty("corrected_phone");
      expect(await dialled(id)).toEqual([FIRST, FIRST]);
    });

    it("a won lead keeps the number it was won with", async () => {
      const id = await post(FIRST);
      await db.lead.update({ where: { id }, data: { status: "won", outcome: "won" } });
      await update({ phone: FIXED });
      expect(await fields(id)).not.toHaveProperty("corrected_phone");
    });
  });
});
