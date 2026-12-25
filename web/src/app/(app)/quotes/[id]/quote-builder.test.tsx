import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { QuoteDTO } from "@/app/actions/quotes";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/quotes", () => ({ updateQuote: vi.fn(), setQuoteStatus: vi.fn(), deleteQuote: vi.fn() }));

import { QuoteBuilderClient } from "./QuoteBuilderClient";

it.each([["sending", "Küldés alatt"], ["odd", "odd"], ["sent", "Elküldve"]])("an offer in the state %s opens", (status, label) => {
  const quote = { id: 1, quoteNumber: "AJ-1", title: "Betonvizsgálat", status, personId: null, vatRate: 27, validUntil: null, notes: null,
    discount: null, items: [], companyId: 1, companyName: "Minta Kft.", currency: "HUF", createdAt: new Date("2026-12-01") } as unknown as QuoteDTO;
  const html = renderToStaticMarkup(<QuoteBuilderClient quote={quote} contacts={[]} rates={[]} />);
  expect(html).toContain(label);
  // What the customer holds is not changed or deleted, so the buttons are not there either.
  const final = status !== "odd";
  expect([html.includes("Törlés</button>"), html.includes("Mentés</button>")]).toEqual([!final, !final]);
});

it.each(["rejected", "expired"])("an offer that went out and is %s now offers neither a change nor a way back to draft", (status) => {
  const quote = { id: 1, quoteNumber: "AJ-1", title: "Betonvizsgálat", status, personId: null, vatRate: 27, validUntil: null, notes: null,
    discount: null, items: [], companyId: 1, companyName: "Minta Kft.", currency: "HUF", createdAt: new Date("2026-12-01"), acceptedAt: null } as unknown as QuoteDTO;
  const page = (sentAt: Date | null) => {
    const html = renderToStaticMarkup(<QuoteBuilderClient quote={{ ...quote, sentAt }} contacts={[]} rates={[]} />);
    return ["Törlés</button>", "Mentés</button>", "Piszkozat</button>", "Elküldve</button>"].map((b) => html.includes(b));
  };
  expect(page(new Date("2026-12-02"))).toEqual([false, false, false, true]);
  expect(page(null)).toEqual([true, true, true, true]);
});
