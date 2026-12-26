import { beforeEach, describe, expect, it, vi } from "vitest";

const work = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { work } }));
import { fullName } from "@/lib/utils";
import { works } from "./read";

const now = new Date("2026-12-26T10:00:00Z");
const row = (o: object) => ({
  id: 1, leadId: 2, title: "Slab", kind: "service", netAmount: null, nextDue: now, startedAt: null, doneAt: null, cancelledAt: null, invoicedAt: null, paymentDue: null, paidAt: null,
  acceptedAt: now, assignedToId: null, assignedTo: null, tasks: [], company: null, person: { id: 3, firstName: "Márton", lastName: "Szabó" }, ...o,
});
const named = async (o: object, ...rest: [] | [Parameters<typeof works>[4]]) => {
  work.findMany.mockResolvedValue([row(o)]);
  const [w] = await works(1, {}, now, 500, ...rest);
  return { customer: w.customer, person: w.person };
};

describe("whose a job is", () => {
  beforeEach(() => work.findMany.mockReset());
  it("a person is written with the family name first: as the customer, and beside their company", async () => {
    expect(await named({})).toEqual({ customer: "Szabó Márton", person: null });
    expect(await named({ company: { id: 4, name: "Minta Kft." } })).toEqual({ customer: "Minta Kft.", person: "Szabó Márton" });
  });
  it("somebody with one name goes by it, and with none by what the job is", async () => {
    expect(await named({ person: { id: 3, firstName: "Márton", lastName: "-" } })).toEqual({ customer: "Márton", person: null });
    expect(await named({ person: { id: 3, firstName: "-", lastName: "-" } })).toEqual({ customer: "Slab", person: null });
  });
  it("another order only for who asks for it: what other programs read does not change", async () => {
    expect(await named({}, (p) => fullName(p.firstName, p.lastName))).toEqual({ customer: "Márton Szabó", person: null });
  });
});
