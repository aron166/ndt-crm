import { describe, expect, it } from "vitest";
import type { QuoteListItem } from "@/app/actions/quotes";
import { isStale, shownState, waitingOffers, waitShare } from "./waiting";

const now = new Date("2026-12-26T10:00:00Z");
const offer = (over: Partial<QuoteListItem>) => ({ id: 1, companyName: "Minta Kft.", status: "sent", currency: "HUF", netAmount: 100_000, validUntil: null, lastAt: now, leadId: 1, outcome: "open", workId: null, ...over }) as QuoteListItem;

describe("offers waiting for an answer", () => {
  it("only those that are out, the oldest first, days counted on the calendar", () => {
    const { rows, sum } = waitingOffers([
      offer({ id: 1, lastAt: new Date("2026-12-25T22:30:00Z") }), // 23:30 yesterday in Budapest
      offer({ id: 2, lastAt: new Date("2026-12-12T09:00:00Z"), netAmount: 50_000 }),
      offer({ id: 3, status: "accepted", netAmount: 9e6 }), offer({ id: 4, status: "draft" }),
    ], now);
    expect(rows.map((r) => [r.id, r.days])).toEqual([[2, 14], [1, 1]]);
    expect(sum).toBe(150_000);
  });

  it("an offer whose sale is over waits for nobody and stands under its own state", () => {
    const offers = [
      offer({ id: 1 }), offer({ id: 2, outcome: "lost", lastAt: new Date("2026-11-01T09:00:00Z") }), offer({ id: 3, outcome: "won" }),
      offer({ id: 4, leadId: null, outcome: null }), offer({ id: 5, outcome: "lost", status: "rejected" }), offer({ id: 6, outcome: "won", status: "accepted", workId: 9 }),
    ];
    expect(waitingOffers(offers, now).rows.map((r) => r.id).sort()).toEqual([1, 4]);
    expect(waitingOffers(offers, now).sum).toBe(200_000);
    expect(offers.map(shownState)).toEqual(["sent", "lost", "won", "sent", "rejected", "accepted"]);
  });

  it("an offer from before the sale was lost and opened again was refused with it", () => {
    const offers = [offer({ id: 1, pastRound: true, lastAt: new Date("2026-11-01T09:00:00Z"), validUntil: new Date("2026-11-15") }), offer({ id: 2 }), offer({ id: 3, pastRound: true, outcome: "won" }), offer({ id: 4, pastRound: true, status: "accepted", workId: 9 })];
    expect(offers.map(shownState)).toEqual(["lost", "sent", "lost", "accepted"]);
    expect(waitingOffers(offers, now)).toMatchObject({ rows: [{ id: 2 }], sum: 100_000 });
    expect(isStale(offers[0], now)).toBe(false);
  });

  it("an offer in another money or without a price is listed and not summed", () => {
    const { rows, sum } = waitingOffers([offer({ id: 1, currency: "EUR", netAmount: 900 }), offer({ id: 2, netAmount: 0 }), offer({ id: 3 })], now);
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
