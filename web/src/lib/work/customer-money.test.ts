import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", () => ({ db: {} }));
import { moneyOf } from "./customer-money";

const day = (n: number) => new Date(Date.UTC(2026, 11, n, 10));
const job = (o: object = {}) => ({ net: 100_000, invoicedAt: day(1), paymentDue: day(20), paidAt: null, ...o });

describe("what a customer owes", () => {
  it("adds up what is invoiced and not paid, and says how late the first one is", () => {
    expect(moneyOf([job(), job({ net: 50_000, paymentDue: day(24) })], day(26))).toEqual({ owes: 150_000, lateDays: 6, paid: 0 });
  });
  it("what is due today or later is owed, not late", () => {
    expect(moneyOf([job({ paymentDue: day(26) })], day(26)).lateDays).toBe(0);
    expect(moneyOf([job({ paymentDue: null })], day(26))).toEqual({ owes: 100_000, lateDays: 0, paid: 0 });
  });
  it("a paid one, a free one and one without an invoice are not owed", () => {
    expect(moneyOf([job({ paidAt: day(10) }), job({ net: 0 }), job({ invoicedAt: null })], day(26))).toEqual({ owes: 0, lateDays: 0, paid: 100_000 });
  });
});
