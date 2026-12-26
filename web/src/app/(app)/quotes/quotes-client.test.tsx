import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { QuoteListItem } from "@/app/actions/quotes";

vi.mock("@/components/astryx/PageHeader", () => ({ PageHeader: () => null }));

import { QuotesClient } from "./QuotesClient";

const quote = (over: Record<string, unknown>) =>
  ({ id: 1, quoteNumber: "AJ-1", title: "Betonvizsgálat", status: "sent", leadId: null, companyId: 1, companyName: "Minta Kft.",
    grossAmount: 127000, currency: "HUF", validUntil: null, lastAt: new Date("2026-12-22"), ...over }) as unknown as QuoteListItem;

describe("Ajánlatok list", () => {
  it("an offer without a price says so instead of 0 Ft", () => {
    const html = renderToStaticMarkup(<QuotesClient quotes={[quote({ grossAmount: 0 })]} />);
    expect(html).toContain("No price");
    expect(html).not.toMatch(/>0\s*Ft</);
  });

  it("a state without a label does not crash the page", () => {
    expect(renderToStaticMarkup(<QuotesClient quotes={[quote({ status: "sending" })]} />)).toContain("Sending");
    expect(renderToStaticMarkup(<QuotesClient quotes={[quote({ status: "odd" })]} />)).toContain("odd");
  });

  it("a row opens the opportunity the offer was made on; an old one opens its own page", () => {
    expect(renderToStaticMarkup(<QuotesClient quotes={[quote({ leadId: 12 })]} />)).toContain('href="/leads/12"');
    expect(renderToStaticMarkup(<QuotesClient quotes={[quote({ id: 7 })]} />)).toContain('href="/quotes/7"');
  });

  it("an empty list says where offers are made", () => {
    const html = renderToStaticMarkup(<QuotesClient quotes={[]} />);
    expect(html).toContain("Offers are made on an opportunity.");
    expect(html).toContain('href="/leads"');
  });

  it("a station of the line filters the list; an unknown status shows everything", () => {
    const quotes = [quote({}), quote({ id: 2, status: "accepted", companyName: "Próba Zrt." })];
    const sent = renderToStaticMarkup(<QuotesClient quotes={quotes} status="sent" />);
    expect(sent).toContain("Minta Kft.");
    expect(sent).not.toContain("Próba Zrt.");
    expect(renderToStaticMarkup(<QuotesClient quotes={quotes} status="odd" />)).toContain("Próba Zrt.");
  });
});
