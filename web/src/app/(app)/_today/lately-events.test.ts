import { expect, it } from "vitest";
import type { WorkRow } from "@/lib/work/read";
import { agoText, latelyOf } from "./lately-events";

const now = new Date("2026-12-26T10:00:00Z"), ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const job = (id: number, x: Partial<WorkRow>): WorkRow => ({ id, leadId: id, title: "", kind: "service", customer: `Cég ${id}`, person: null, owner: null, ownerId: null, net: 100, place: "todo", label: "", step: null, due: null, finished: false, acceptedAt: ago(9), endedAt: null, invoicedAt: null, invoiceNumber: null, paymentDue: null, paidAt: null, ...x });

it("tells the newest things, money before the rest of the same day, nothing older than a month", () => {
  const r = latelyOf(
    [{ id: 1, name: "Új Kft.", created: ago(1) }, { id: 2, name: "Régi Kft.", created: ago(60) }],
    [job(3, { place: "paid", endedAt: ago(1) }), job(4, { acceptedAt: ago(0) }), job(5, { place: "cancelled", acceptedAt: ago(0) })],
    [{ id: 6, name: "Ajánlat Kft.", leadId: 6, days: 2, sum: null, late: false }, { id: 7, name: "B", leadId: null, days: 12, sum: 5, late: false }], now,
  );
  expect(r.map((e) => [e.word, e.name, agoText(e.days, now)])).toEqual([
    ["Accepted", "Cég 4", "today"], ["Paid", "Cég 3", "yesterday"], ["Enquiry", "Új Kft.", "yesterday"], ["Offer", "Ajánlat Kft.", "24 Dec"], ["Accepted", "Cég 3", "17 Dec"], ["Offer", "B", "14 Dec"],
  ]);
  expect([r[3].href, r[5].href]).toEqual(["/leads/6", "/quotes/7"]);
});
