import { describe, expect, it } from "vitest";
import type { QuoteListItem } from "@/app/actions/quotes";
import { waitingOffers, waitShare } from "./waiting";

const now = new Date("2026-12-26T10:00:00Z");
const offer = (over: Partial<QuoteListItem>) => ({ id: 1, companyName: "Minta Kft.", status: "sent", currency: "HUF", grossAmount: 100_000, validUntil: null, lastAt: now, leadId: 1, ...over }) as QuoteListItem;

describe("offers waiting for an answer", () => {
  it("only those that are out, the oldest first, days counted on the calendar", () => {
    const { rows, sum } = waitingOffers([
      offer({ id: 1, lastAt: new Date("2026-12-25T22:30:00Z") }), // 23:30 yesterday in Budapest
      offer({ id: 2, lastAt: new Date("2026-12-12T09:00:00Z"), grossAmount: 50_000 }),
      offer({ id: 3, status: "accepted", grossAmount: 9e6 }), offer({ id: 4, status: "draft" }),
    ], now);
    expect(rows.map((r) => [r.id, r.days])).toEqual([[2, 14], [1, 1]]);
    expect(sum).toBe(150_000);
  });

  it("an offer in another money or without a price is listed and not summed", () => {
    const { rows, sum } = waitingOffers([offer({ id: 1, currency: "EUR", grossAmount: 900 }), offer({ id: 2, grossAmount: 0 }), offer({ id: 3 })], now);
    expect(rows.map((r) => r.sum)).toEqual([null, null, 100_000]);
    expect(sum).toBe(100_000);
  });

  it("late from the day after it was good until", () => {
    const late = (validUntil: string) => waitingOffers([offer({ validUntil: new Date(validUntil) })], now).rows[0].late;
    expect([late("2026-12-25"), late("2026-12-26")]).toEqual([true, false]);
  });

  it("the line is full at 14 days and never empty", () => {
    expect([waitShare(0), waitShare(7), waitShare(14), waitShare(40)]).toEqual([0.02, 0.5, 1, 1]);
  });
});
