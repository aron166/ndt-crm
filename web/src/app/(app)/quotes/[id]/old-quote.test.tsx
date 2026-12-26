import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuoteDTO } from "@/app/actions/quotes";

const getQuote = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/quotes", () => ({ getQuote }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("404"); },
  redirect: (to: string) => { throw new Error(`to ${to}`); },
}));

import QuotePage from "./page";

const quote: QuoteDTO = {
  id: 7, companyId: 3, companyName: "Minta Kft.", personId: 5, personName: "Kiss Éva", leadId: null, dealId: null, template: null,
  quoteNumber: "AJ-2026-0007", title: "Betonvizsgálat", status: "sent", currency: "HUF", vatRate: 27,
  netAmount: 90000, vatAmount: 24300, grossAmount: 114300, validUntil: new Date("2026-12-31"), notes: "Fizetés 8 napon belül",
  sentAt: new Date("2026-12-02"), acceptedAt: null, createdAt: new Date("2026-12-01"), updatedAt: new Date("2026-12-01"),
  discount: { type: "percent", value: 10 },
  items: [
    { costCode: "KID", description: "Kiszállási díj", quantity: 1, unit: "alkalom", unitRate: 100000, amount: 100000, included: true },
    { costCode: "DOD", description: "Nem kért tétel", quantity: 1, unit: "db", unitRate: 5000, amount: 5000, included: false },
  ],
};
const open = async (over: Partial<QuoteDTO> = {}, id = "7") => {
  getQuote.mockResolvedValue({ ...quote, ...over });
  return renderToStaticMarkup(await QuotePage({ params: Promise.resolve({ id }) }));
};

describe("an old offer built by hand", () => {
  beforeEach(() => getQuote.mockReset());

  it("shows the number, customer, state, dates, lines, totals and the PDF, with nothing to change", async () => {
    const html = await open();
    for (const text of ["AJ-2026-0007", "Minta Kft.", "Kiss Éva", "Sent", "1 Dec 2026", "2 Dec 2026", "31 Dec 2026", "Call-out fee",
      "100,000 Ft", "-10,000 Ft", "90,000 Ft", "24,300 Ft", "114,300 Ft", "Fizetés 8 napon belül", 'href="/quotes/7/pdf"', 'href="/companies/3"']) expect(html).toContain(text);
    expect(html).not.toContain("Nem kért tétel"); // unticked: not in the PDF either
    expect(html.split("</header>")[1]).not.toMatch(/<(button|input|select|textarea)/); // the search of the header is not a change
  });

  it.each([["sending", "Sending"], ["odd", "odd"], ["rejected", "Rejected"]])("opens in the state %s", async (status, label) => {
    expect(await open({ status: status as QuoteDTO["status"], items: [], discount: null })).toContain(label);
  });

  it("one that hangs on an opportunity still opens here, because the opportunity does not list it", async () => {
    expect(await open({ leadId: 12 })).toContain('href="/leads/12"');
  });

  it("an offer made on an opportunity opens there", async () => {
    await expect(open({ leadId: 12, template: "demo" })).rejects.toThrow("to /leads/12");
  });

  it("an unknown or odd address is a 404", async () => {
    await expect(open({}, "x")).rejects.toThrow("404");
    getQuote.mockResolvedValue(null);
    await expect(QuotePage({ params: Promise.resolve({ id: "9" }) })).rejects.toThrow("404");
  });
});
