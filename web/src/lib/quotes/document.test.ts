import { describe, it, expect } from "vitest";
import { quoteDocModel, readQuoteMeta } from "./document";
import { offerConfigFromSettings } from "@/lib/offers/offer";
import type { QuoteDTO } from "@/app/actions/quotes";

const base: QuoteDTO = {
  id: 1, companyId: 1, companyName: "Minta Kft.", personId: null, personName: null, leadId: null, dealId: null, template: null,
  quoteNumber: "AJ-2026-0001", title: "Betonvizsgálat", status: "draft", currency: "HUF", vatRate: 27,
  netAmount: 90000, vatAmount: 24300, grossAmount: 114300, validUntil: null, notes: null, sentAt: null, acceptedAt: null,
  createdAt: new Date("2026-12-14"), updatedAt: new Date("2026-12-14"),
  discount: { type: "percent", value: 10 },
  items: [
    { costCode: "KID", description: "Kiszállási díj", quantity: 1, unit: "alkalom", unitRate: 100000, amount: 100000, included: true },
    { costCode: "DOD", description: "Dokumentációs díj", quantity: 1, unit: "db", unitRate: 5000, amount: 5000, included: false },
  ],
};

describe("quoteDocModel", () => {
  it("brands the document BetonRadar and never prints Controllabor", () => {
    const m = quoteDocModel(base, offerConfigFromSettings({}).issuer);
    expect(m.issuerName).toBe("BetonRadar");
    expect(m.footer).toContain("BetonRadar");
    expect(m.footer).toContain("betonradar.hu");
    expect(m.issuerLines.join(" ")).toContain("info@betonradar.hu");
    expect(JSON.stringify(m)).not.toMatch(/controllabor/i);
  });
  it("prints legal details only when filled", () => {
    const empty = quoteDocModel(base, offerConfigFromSettings({}).issuer);
    expect(empty.issuerLines.join(" ")).not.toMatch(/Adószám/);
    const filled = quoteDocModel(base, offerConfigFromSettings({ offers: { issuer: { legalName: "Teszt Kft.", taxNumber: "12345678-1-42" } } }).issuer);
    expect(filled.issuerLines).toContain("Teszt Kft.");
    expect(filled.issuerLines).toContain("Adószám: 12345678-1-42");
  });
  it("drops unchecked lines and adds the discount line before the net", () => {
    const m = quoteDocModel(base, offerConfigFromSettings({}).issuer);
    expect(m.rows.map((r) => r.description)).toEqual(["Kiszállási díj"]);
    expect(m.discountRow).toEqual({ label: "Kedvezmény (10%)", amount: -10000 });
    expect(m.subtotal).toBe(100000);
    expect(m.net).toBe(90000);
  });
  it("renders an old quote with a negative line unchanged", () => {
    const old: QuoteDTO = { ...base, discount: null, items: [
      { costCode: null, description: "Vizsgálat", quantity: 1, unit: "db", unitRate: 100000, amount: 100000, included: true },
      { costCode: null, description: "Kedvezmény", quantity: 1, unit: null, unitRate: -10000, amount: -10000, included: true },
    ] };
    const m = quoteDocModel(old, offerConfigFromSettings({}).issuer);
    expect(m.rows).toHaveLength(2);
    expect(m.discountRow).toBeNull();
    expect([m.net, m.vat, m.gross]).toEqual([90000, 24300, 114300]);
  });
});

describe("readQuoteMeta", () => {
  it("reads discount and excluded positions, ignores junk", () => {
    expect(readQuoteMeta({ discount: { type: "amount", value: 5000, label: "X" }, excluded: [1, "a", 3] }))
      .toEqual({ discount: { type: "amount", value: 5000, label: "X" }, excluded: [1, 3] });
    expect(readQuoteMeta(null)).toEqual({ discount: null, excluded: [] });
    expect(readQuoteMeta({ discount: { type: "bogus", value: 1 } })).toEqual({ discount: null, excluded: [] });
  });
});
