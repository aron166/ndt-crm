import { describe, expect, it } from "vitest";
import { calledThisYear, groupToShow, invoiceStats, isResting, paidSales, pastCustomers, pastGroup, searchPast, type PastCompany, type PastContact } from "./past";

const now = new Date("2026-11-10T11:00:00Z");
const none = { emails: new Set<string>(), domains: new Set<string>() };
let nextId = 1;
const contact = (o: Partial<Omit<PastContact, "person">> = {}, person: Partial<PastContact["person"]> = {}): PastContact => ({
  id: nextId++, phone: null, email: null, isPrimary: false, endedAt: null, ...o,
  person: { id: nextId++, firstName: "Anna", lastName: "Minta", phone: null, email: null, deletedAt: null, ...person },
});
const company = (id: number, contacts: PastContact[] = [], website: string | null = null): PastCompany =>
  ({ id, name: `Minta ${id} Kft.`, city: "Győr", website, pipelineStatus: "8", industryCode: null, teaorCode: null, contacts });
const stats = (...rows: [id: number, count: number, lastYear: number][]) =>
  new Map(rows.map(([id, count, lastYear]) => [id, { count, lastYear }]));
const ids = (rows: { id: number }[]) => rows.map((r) => r.id);

describe("pastCustomers order", () => {
  it("latest invoice year first, then the most invoices: 2022 beats a repeat buyer from 2012", () => {
    const cs = [1, 2, 3, 4].map((id) => company(id));
    expect(ids(pastCustomers(cs, stats([1, 40, 2012], [2, 1, 2022], [3, 2, 2023], [4, 9, 2023]), none, now))).toEqual([4, 3, 2, 1]);
  });
  it("on a tie, someone with a phone comes first", () => {
    const cs = [company(1), company(2, [contact({ phone: "+36300000001" })])];
    expect(ids(pastCustomers(cs, stats([1, 6, 2023], [2, 6, 2023]), none, now))).toEqual([2, 1]);
  });
  it("skips a company without an invoice", () => {
    expect(pastCustomers([company(1)], stats(), none, now)).toEqual([]);
  });
});

describe("paidSales", () => {
  const at = new Date("2026-03-02T10:00:00Z");
  const job = (o: Partial<Parameters<typeof paidSales>[0][number]> = {}) => ({ companyId: 1, net: 100, paidAt: at, invoiceNumber: "E-ABC-1", ...o });
  it("one invoice for two jobs is one sale, and its credit note cancels it", () => {
    const rows = paidSales([job(), job({ net: 50 })], []);
    expect(rows).toEqual([{ companyId: 1, net: 150, year: 2026 }]);
    expect(invoiceStats([...rows, { companyId: 1, net: -150, year: 2026 }]).size).toBe(0);
  });
  it("an imported invoice counts once, however its number was typed", () => {
    expect(paidSales([job({ invoiceNumber: " e-abc -1" })], ["E-ABC-1", null])).toEqual([]);
  });
  it("jobs without a number stay apart, a free one is no sale", () => {
    expect(paidSales([job({ invoiceNumber: null }), job({ invoiceNumber: " " }), job({ net: 0, invoiceNumber: null })], [null, ""])).toHaveLength(2);
  });
});

describe("pastCustomers phone", () => {
  const one = (...c: PastContact[]) => pastCustomers([company(1, c)], stats([1, 1, 2023]), none, now)[0];
  it("uses the person's phone when the contact has none or a blank one", () => {
    expect(one(contact({}, { phone: "+36300000002" })).phone).toBe("+36300000002");
    expect(one(contact({ phone: " " }, { phone: "+36300000002" })).phone).toBe("+36300000002");
    expect(one(contact({ phone: "+36300000001" }, { phone: "+36300000002" })).phone).toBe("+36300000001");
  });
  it("picks a contact with a phone over a primary one without", () => {
    const r = one(contact({ isPrimary: true }), contact({}, { firstName: "Béla", phone: "+36300000003" }));
    expect(r).toMatchObject({ contact: "Minta Béla", phone: "+36300000003" });
  });
  it("ignores ended contacts and deleted persons", () => {
    const r = one(
      contact({ phone: "+36300000001", endedAt: new Date("2024-01-01") }),
      contact({ phone: "+36300000002" }, { deletedAt: new Date("2024-01-01") }),
    );
    expect(r).toMatchObject({ contact: null, phone: null });
  });
});

describe("pastCustomers suppression", () => {
  const run = (c: PastCompany, s: Partial<typeof none>) => pastCustomers([c], stats([1, 9, 2023]), { ...none, ...s }, now);
  it("drops the company when its domain is suppressed, by website, contact or former contact", () => {
    const domains = new Set(["minta.example"]);
    expect(run(company(1, [], "https://www.minta.example/kapcsolat"), { domains })).toEqual([]);
    expect(run(company(1, [contact({ email: "a@minta.example" })]), { domains })).toEqual([]);
    expect(run(company(1, [contact({ endedAt: new Date("2024-01-01") }, { email: "a@minta.example" }), contact()]), { domains })).toEqual([]);
  });
  it("drops the company when its only contact is suppressed", () => {
    expect(run(company(1, [contact({ phone: "+36300000001" }, { email: "a@minta.example" })]), { emails: new Set(["a@minta.example"]) })).toEqual([]);
  });
  it("reads every address in a field that holds several", () => {
    expect(run(company(1, [contact({ email: "x@minta.example:::a@minta.example; y@minta.example" })]), { emails: new Set(["a@minta.example"]) })).toEqual([]);
  });
  it("shows the colleague instead of a suppressed contact", () => {
    const c = company(1, [
      contact({ phone: "+36300000001", email: "a@minta.example", isPrimary: true }),
      contact({ phone: "+36300000002", email: "b@minta.example" }, { firstName: "Béla" }),
    ]);
    expect(run(c, { emails: new Set(["a@minta.example"]) })[0]).toMatchObject({ contact: "Minta Béla", phone: "+36300000002" });
  });
});

describe("pastGroup", () => {
  it.each([
    ["F", "4120", "builders"], ["M", "7112", "builders"], ["C", "7120", "builders"], ["Építőipar", "2511", "builders"],
    ["C", "2511", "industry"], ["M", "7219", "other"], ["G", null, "other"], [null, null, "other"],
  ])("%s / %s -> %s", (industry, teaor, group) => expect(pastGroup(industry, teaor)).toBe(group));
});

describe("groupToShow", () => {
  it("opens the first group with somebody in it, an asked one always", () => {
    expect(groupToShow([{ group: "other" }], undefined).key).toBe("other");
    expect(groupToShow([{ group: "other" }, { group: "industry" }], undefined).key).toBe("industry");
    expect(groupToShow([{ group: "other" }], "builders").key).toBe("builders");
    expect(groupToShow([], "nonsense").key).toBe("builders");
  });
});

describe("searchPast", () => {
  const rows = [{ name: "Minta Kft.", contact: "Kiss Anna", city: "Győr", phone: "+36 30 111 2233" }, { name: "Próba Zrt.", contact: null, city: null, phone: null }];
  it("finds by company, person, town and the digits of a number; nothing asked is everybody", () => {
    const found = (q: string) => searchPast(rows, q).map((r) => r.name);
    expect([found("próba"), found("anna"), found("GYŐR"), found("30 1112")]).toEqual([["Próba Zrt."], ["Minta Kft."], ["Minta Kft."], ["Minta Kft."]]);
    expect(found(" ")).toHaveLength(2);
    expect(found("2")).toHaveLength(0);
  });
});

describe("pastCustomers after a call", () => {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const run = (calls: [number, string | null, number][]) =>
    pastCustomers([1, 2, 3].map((id) => company(id)), stats([1, 9, 2023], [2, 5, 2023], [3, 1, 2023]), none, now,
      new Map(calls.map(([id, outcome, d]) => [id, { outcome, at: ago(d) }])));
  it("puts a company called lately at the end and keeps the rest in order", () => {
    expect(ids(run([[1, "note", 0]]))).toEqual([2, 3, 1]);
  });
  it("leaves off a company that asked us not to call, whatever the latest call was", () => {
    const cs = [1, 2, 3].map((id) => company(id));
    const s = stats([1, 9, 2023], [2, 5, 2023], [3, 1, 2023]);
    expect(ids(pastCustomers(cs, s, none, now, new Map([[2, { outcome: "no_answer", at: ago(400) }]]), new Set([2])))).toEqual([1, 3]);
  });
  it("brings an unanswered call back after 3 days, any other result after 90", () => {
    expect(isResting({ outcome: "no_answer", at: ago(2) }, now)).toBe(true);
    expect(isResting({ outcome: "no_answer", at: ago(4) }, now)).toBe(false);
    expect(isResting({ outcome: "bad_number", at: ago(4) }, now)).toBe(true);
    expect(isResting({ outcome: "note", at: ago(91) }, now)).toBe(false);
    expect(isResting(null, now)).toBe(false);
  });
});

describe("what a past customer bought for", () => {
  const row = (net: number | null, o: object = {}) => ({ companyId: 1, net, year: 2025, ...o });
  const bought = (...rows: ReturnType<typeof row>[]) => invoiceStats(rows).get(1)?.bought;
  it("adds up the net sums, a partial credit takes its part away", () => {
    expect(bought(row(100_000), row(480_000), row(-80_000))).toBe(500_000);
    expect(bought(row(100_000), row(480_000), row(-100_000))).toBe(480_000);
  });
  it("only forints add up; without a known price there is no sum", () => {
    expect(bought(row(100_000), row(900, { foreign: true }))).toBe(100_000);
    expect(bought(row(900, { foreign: true }))).toBeNull();
    expect(bought(row(null))).toBeNull();
  });
});

describe("calledThisYear", () => {
  const at = (s: string) => calledThisYear({ outcome: null, at: new Date(s) }, new Date("2026-01-02T09:00:00Z"));
  it("goes by the calendar year in Budapest", () => {
    expect([at("2025-12-31T22:30:00Z"), at("2025-12-31T23:30:00Z"), at("2026-01-02T08:00:00Z")]).toEqual([false, true, true]);
    expect(calledThisYear(null, now)).toBe(false);
  });
});
