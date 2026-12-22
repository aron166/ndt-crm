import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { QuoteDTO } from "@/app/actions/quotes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/quotes", () => ({ updateQuote: vi.fn(), setQuoteStatus: vi.fn(), deleteQuote: vi.fn() }));

import { QuoteBuilderClient } from "./QuoteBuilderClient";

it.each([["sending", "Küldés alatt"], ["odd", "odd"], ["sent", "Elküldve"]])("an offer in the state %s opens", (status, label) => {
  const quote = { id: 1, quoteNumber: "AJ-1", title: "Betonvizsgálat", status, personId: null, vatRate: 27, validUntil: null, notes: null,
    discount: null, items: [], companyId: 1, companyName: "Minta Kft.", currency: "HUF", createdAt: new Date("2026-12-01") } as unknown as QuoteDTO;
  expect(renderToStaticMarkup(<QuoteBuilderClient quote={quote} contacts={[]} rates={[]} />)).toContain(label);
});
