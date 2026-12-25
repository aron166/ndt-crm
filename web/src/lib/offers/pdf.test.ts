// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import { robotoFile } from "@/test/roboto";
import { buildOffer, offerConfigFromSettings, offerTotals, type OfferPdfDoc } from "./offer";
import { renderOfferPdf } from "./pdf";

const realFetch = globalThis.fetch;
vi.stubGlobal("fetch", async (url: string | URL | Request) => new Response(await robotoFile(String(url), realFetch) as BodyInit));
afterAll(() => vi.unstubAllGlobals());

function doc(): OfferPdfDoc {
  const issuer = { legalName: "Minta Kft.", brand: "Minta", address: "Győr", taxNumber: "1", companyRegNo: "1" };
  const built = buildOffer({ template: "demo" }, offerConfigFromSettings({ offers: { issuer } }));
  if ("error" in built) throw new Error(built.error);
  return {
    quoteNumber: "AJ-2026-0001", title: built.title, createdAt: new Date("2026-12-01T09:00:00Z"), validUntil: new Date("2026-12-31T09:00:00Z"), currency: "HUF",
    vatRate: built.vatRate, totals: offerTotals(built.lines, built.vatRate), lines: built.lines, meta: built.meta,
    customer: { company: "Tűzhely Bt.", contactName: "Teszt Ődön", email: "teszt@example.test", phone: null },
  };
}
const fontNames = (pdf: Buffer) => [...new Set(pdf.toString("latin1").match(/[A-Z]{6}\+Roboto-\w+/g))];

describe("renderOfferPdf", () => {
  it("gives the same bytes on every render, or the mail service refuses a repeated send", async () => {
    const first = await renderOfferPdf(doc());
    const second = await renderOfferPdf(doc());
    expect(first.subarray(0, 5).toString()).toBe("%PDF-");
    expect(fontNames(first)).toHaveLength(2); // regular and bold are really embedded
    expect(new Set(fontNames(first).map((n) => n.slice(0, 6))).size).toBe(2); // and each subset has its own tag
    expect(second.equals(first)).toBe(true);
  });
});
