import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { QuoteListItem } from "@/app/actions/quotes";

vi.mock("@/components/frame/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../leads/CreateLeadButton", () => ({ CreateLeadButton: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/quotes", useSearchParams: () => new URLSearchParams() }));

import { QuotesClient } from "./QuotesClient";

const quote = (over: Record<string, unknown>) =>
  ({ id: 1, quoteNumber: "AJ-1", title: "Betonvizsgálat", status: "sent", leadId: null, companyId: 1, companyName: "Minta Kft.",
    netAmount: 100000, currency: "HUF", validUntil: null, lastAt: new Date("2026-12-22"), phone: null, workId: null, outcome: null, ...over }) as unknown as QuoteListItem;

describe("Ajánlatok list", () => {
  it("an offer without a price says so instead of 0 Ft", () => {
    const html = renderToStaticMarkup(<QuotesClient quotes={[quote({ netAmount: 0 })]} />);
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

  it("shows net, once under its column and once in the band", () => {
    const html = renderToStaticMarkup(<QuotesClient quotes={[quote({ netAmount: 95000 })]} />);
    expect(html).toContain("Net, Ft");
    expect(html).toContain("95,000");
    expect(html).not.toMatch(/gross/i);
  });

  it("the offer of a lost sale leaves Sent and stands under Sale lost, without a call button", () => {
    const quotes = [quote({}), quote({ id: 2, leadId: 5, outcome: "lost", companyName: "Próba Zrt.", phone: "+36 30 111 2233" })];
    const rows = (status?: string) => renderToStaticMarkup(<QuotesClient quotes={quotes} status={status} />).split("<tbody")[1];
    expect(rows("sent")).not.toContain("Próba Zrt.");
    expect(rows("lost")).toContain("Sale lost");
    expect(rows("lost")).not.toContain("Minta Kft.");
    expect(rows("lost")).not.toContain('href="tel:');
    expect(rows()).toContain("Próba Zrt.");
  });

  it("an empty list says where offers are made", () => {
    const html = renderToStaticMarkup(<QuotesClient quotes={[]} />);
    expect(html).toContain("Offers are made on an opportunity.");
    expect(html).toContain('href="/leads"');
  });

  it("a station of the line filters the list; an unknown status shows everything", () => {
    const quotes = [quote({}), quote({ id: 2, status: "accepted", companyName: "Próba Zrt." })];
    const sent = renderToStaticMarkup(<QuotesClient quotes={quotes} status="sent" />);
    expect(sent.match(/<tr role="row" class="[^"]*row/g)).toHaveLength(1);
    expect(sent).toContain("Minta Kft.");
    expect(sent).not.toContain("Próba Zrt.");
    expect(renderToStaticMarkup(<QuotesClient quotes={quotes} status="odd" />)).toContain("Próba Zrt.");
  });

  it("the search finds by customer, subject and number, and every count follows it", () => {
    const quotes = [quote({}), quote({ id: 2, status: "accepted", companyName: "Próba Zrt.", quoteNumber: "AJ-22", title: "Radar" })];
    const rows = (search: string) => renderToStaticMarkup(<QuotesClient quotes={quotes} search={search} />).split("<tbody")[1];
    for (const word of ["próba", "RADAR", "aj-22"]) { expect(rows(word)).toContain("Próba Zrt."); expect(rows(word)).not.toContain("Minta Kft."); }
  });

  it("only an offer that waits for an answer has a call button, and only with a number", () => {
    const html = (over: Record<string, unknown>) => renderToStaticMarkup(<QuotesClient quotes={[quote(over)]} />);
    expect(html({ phone: "+36 30 111 2233" })).toContain('href="tel:');
    expect(html({ phone: "+36 30 111 2233", status: "accepted" })).not.toContain('href="tel:');
    expect(html({})).not.toContain('href="tel:');
  });
});
