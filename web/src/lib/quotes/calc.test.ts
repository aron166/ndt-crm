import { describe, it, expect } from "vitest";
import { lineAmount, netTotal, quoteTotals, subtotalsByCode, discountError, discountAmount, discountLabel, templateQuoteEditError } from "./calc";

describe("lineAmount", () => {
  it("multiplies quantity by unit rate", () => {
    expect(lineAmount({ quantity: 3, unitRate: 1000 })).toBe(3000);
  });
  it("rounds to whole HUF", () => {
    expect(lineAmount({ quantity: 1.5, unitRate: 333 })).toBe(500); // 499.5 → 500
  });
  it("is 0 when quantity or rate is missing", () => {
    expect(lineAmount({ quantity: 5, unitRate: null })).toBe(0);
    expect(lineAmount({ quantity: null, unitRate: 1000 })).toBe(0);
    expect(lineAmount({})).toBe(0);
  });
});

describe("netTotal", () => {
  it("sums billable lines and ignores incomplete ones", () => {
    const net = netTotal([
      { quantity: 2, unitRate: 5000 }, // 10000
      { quantity: 1, unitRate: 3000 }, // 3000
      { description: "free note", quantity: null, unitRate: null }, // 0
    ]);
    expect(net).toBe(13000);
  });
  it("is 0 for an empty quote", () => {
    expect(netTotal([])).toBe(0);
  });
});

describe("quoteTotals", () => {
  it("applies the Hungarian 27% VAT", () => {
    const t = quoteTotals([{ quantity: 1, unitRate: 100000 }], 27);
    expect(t).toEqual({ subtotal: 100000, discount: 0, net: 100000, vat: 27000, gross: 127000 });
  });
  it("rounds VAT to whole HUF", () => {
    const t = quoteTotals([{ quantity: 1, unitRate: 333 }], 27);
    expect(t.vat).toBe(90); // 89.91 → 90
    expect(t.gross).toBe(423);
  });
  it("treats a 0 / invalid rate as no VAT", () => {
    expect(quoteTotals([{ quantity: 1, unitRate: 1000 }], 0).vat).toBe(0);
    expect(quoteTotals([{ quantity: 1, unitRate: 1000 }], Number.NaN).vat).toBe(0);
  });
});

describe("subtotalsByCode", () => {
  it("groups line amounts by cost code in first-seen order", () => {
    const rows = subtotalsByCode([
      { costCode: "KID", quantity: 10, unitRate: 200 }, // 2000
      { costCode: "SZD", quantity: 2, unitRate: 5000 }, // 10000
      { costCode: "KID", quantity: 5, unitRate: 200 }, // 1000 → KID total 3000
    ]);
    expect(rows).toEqual([
      { code: "KID", amount: 3000 },
      { code: "SZD", amount: 10000 },
    ]);
  });
  it("buckets code-less lines under empty string", () => {
    expect(subtotalsByCode([{ description: "x", quantity: 1, unitRate: 100 }])).toEqual([
      { code: "", amount: 100 },
    ]);
  });
});

describe("line choice (included flag)", () => {
  it("an unchecked line does not count", () => {
    expect(netTotal([
      { quantity: 1, unitRate: 20000 },
      { quantity: 1, unitRate: 5000, included: false },
    ])).toBe(20000);
  });
  it("a custom line without cost code counts", () => {
    expect(quoteTotals([{ costCode: "KID", quantity: 10, unitRate: 200 }, { description: "Egyedi", quantity: 2, unitRate: 1500 }], 27).net).toBe(5000);
  });
});

describe("discount", () => {
  const lines = [{ quantity: 1, unitRate: 100000 }];
  it("percent discount lowers the net, VAT on the discounted net", () => {
    expect(quoteTotals(lines, 27, { type: "percent", value: 10 })).toEqual({ subtotal: 100000, discount: 10000, net: 90000, vat: 24300, gross: 114300 });
  });
  it("fixed forint discount", () => {
    expect(quoteTotals(lines, 27, { type: "amount", value: 25000 })).toEqual({ subtotal: 100000, discount: 25000, net: 75000, vat: 20250, gross: 95250 });
  });
  it("rejects negative, over 100 percent, over the net", () => {
    expect(discountError({ type: "percent", value: -1 }, 100000)).not.toBeNull();
    expect(discountError({ type: "amount", value: -1 }, 100000)).not.toBeNull();
    expect(discountError({ type: "percent", value: 101 }, 100000)).not.toBeNull();
    expect(discountError({ type: "amount", value: 100001 }, 100000)).not.toBeNull();
    expect(discountError({ type: "amount", value: Number.NaN }, 100000)).not.toBeNull();
    expect(discountError({ type: "percent", value: 100 }, 100000)).toBeNull();
    expect(discountError({ type: "amount", value: 100000 }, 100000)).toBeNull();
    expect(discountError(null, 100000)).toBeNull();
  });
  it("totals never go below 0 (amount clamped to the net)", () => {
    expect(discountAmount({ type: "amount", value: 500000 }, 100000)).toBe(100000);
    expect(quoteTotals(lines, 27, { type: "amount", value: 500000 }).gross).toBe(0);
  });
  it("labels the line with the percent or the plain label", () => {
    expect(discountLabel({ type: "percent", value: 10 })).toBe("Kedvezmény (10%)");
    expect(discountLabel({ type: "amount", value: 5000, label: "Törzsvásárlói kedvezmény" })).toBe("Törzsvásárlói kedvezmény");
  });
  it("rejects a label longer than 100 characters (Vanda #222-4)", () => {
    expect(discountError({ type: "percent", value: 5, label: "x".repeat(101) }, 100000)).not.toBeNull();
    expect(discountError({ type: "percent", value: 5, label: "x".repeat(100) }, 100000)).toBeNull();
  });
  it("lead-offer quotes take no discount or unchecked line (Vanda #222-1)", () => {
    expect(templateQuoteEditError("demo", { discount: { type: "percent", value: 5 }, lines: [] })).not.toBeNull();
    expect(templateQuoteEditError("demo", { discount: null, lines: [{ included: false }] })).not.toBeNull();
    expect(templateQuoteEditError("demo", { discount: null, lines: [{ included: true }, {}] })).toBeNull();
    expect(templateQuoteEditError(null, { discount: { type: "percent", value: 5 }, lines: [{ included: false }] })).toBeNull();
  });
  it("subtotalsByCode skips unchecked lines (Vanda #222-7)", () => {
    expect(subtotalsByCode([{ costCode: "KID", quantity: 1, unitRate: 100 }, { costCode: "KID", quantity: 1, unitRate: 50, included: false }]))
      .toEqual([{ code: "KID", amount: 100 }]);
  });
  it("an old quote with a negative line totals as before", () => {
    expect(quoteTotals([{ quantity: 1, unitRate: 100000 }, { description: "Kedvezmény", quantity: 1, unitRate: -10000 }], 27))
      .toEqual({ subtotal: 90000, discount: 0, net: 90000, vat: 24300, gross: 114300 });
  });
});
