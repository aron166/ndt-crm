// @vitest-environment node
import { afterAll, describe, expect, it, vi } from "vitest";
import { robotoFile } from "@/test/roboto";
import { buildOffer, offerConfigFromSettings, offerTotals, type OfferPdfDoc } from "./offer";
import { renderOfferPdf } from "./pdf";
import { stablePdf } from "./stable-pdf";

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
    // More than one: the order inside the file depends on which part is compressed first.
    const more = [await renderOfferPdf(doc()), ...await Promise.all(Array.from({ length: 8 }, () => renderOfferPdf(doc())))];
    expect(first.subarray(0, 5).toString()).toBe("%PDF-");
    expect(fontNames(first)).toHaveLength(2); // regular and bold are really embedded
    expect(new Set(fontNames(first).map((n) => n.slice(0, 6))).size).toBe(2); // and each subset has its own tag
    expect(more.map((pdf) => pdf.equals(first))).toEqual(more.map(() => true));
  });

  it("is still a sound file: every object is where the table says", async () => {
    const text = (await renderOfferPdf(doc())).toString("latin1");
    const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
    const rows = [...text.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    expect(text.startsWith("xref\n", start)).toBe(true);
    expect(rows.length).toBeGreaterThan(10);
    rows.forEach((o, i) => expect(text.startsWith(`${i + 1} 0 obj`, o)).toBe(true));
  });

  it("leaves a file it does not know as it was", () => {
    const odd = Buffer.from("%PDF-1.7\nno table here");
    expect(stablePdf(odd)).toBe(odd);
  });
});
