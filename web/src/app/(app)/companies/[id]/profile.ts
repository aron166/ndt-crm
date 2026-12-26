import { type DetailField } from "@/components/customer/EditDetails";
import { COMPANY_ATTR_DEFS, type CompanyAttrType } from "@/lib/companies/attributes";

export const DETAILS = [
  { key: "name", label: "Name", required: true, onPage: true },
  { key: "vatNumber", label: "Tax number" },
  { key: "website", label: "Website", type: "url" },
  { key: "zipCode", label: "Postcode" },
  { key: "city", label: "Town" },
  { key: "address", label: "Address" },
  { key: "county", label: "County" },
  { key: "country", label: "Country" },
  { key: "pipelineStatus", label: "Calling", options: ["In the bin", "Not called", "No answer", "Interested", "Not needed", "Wants it", "Pending", "Lost", "Won"].map((label, i) => ({ value: String(i), label })) },
] as const satisfies DetailField<string>[];
export type DetailKey = (typeof DETAILS)[number]["key"];

export interface CompanyData extends Record<Exclude<DetailKey, "name">, string | null> {
  id: number; name: string; linkedinUrl: string | null; leadSource: string | null; accountType: string | null; status: string | null; warmth: string | null; industryCode: string | null; industryEn: string | null; teaorCode: string | null; teaorDescription: string | null; scopeOfActivity: string | null;
  siteZip: string | null; siteCity: string | null; siteStreet: string | null;
  ndtMethods: string[]; productAreas: string[]; materials: string[]; products: string[];
  inspectionFrequency: string | null; hasInternalLab: boolean | null; isPedCompliant: boolean | null;
  competitor1: string | null; competitor2: string | null; competitor3: string | null;
  revenue2022: bigint | null; revenue2023: bigint | null; revenue2024: bigint | null; lat: number | null; lng: number | null;
  createdAt: string | Date; deletedAt?: string | Date | null;
  enrichment?: unknown; closenessScore?: number | null; enrichmentUpdatedAt?: string | Date | null;
}

const PRODUCT_AREA: Record<string, string> = { w: "Welding", wp: "Weld preparation", f: "Manufacturing", c: "Casting", t: "Testing", p: "Pressure equipment" };
const MATERIAL: Record<string, string> = { Fe: "Steel", Al: "Aluminium", Cu: "Copper", AM: "Additive" };
const yesNo = (v: boolean | null) => (v == null ? null : v ? "Yes" : "No");

/** PURE: the group a company is in by its own record, where nobody has set it on this page yet (imports write only the record). */
export function groupOf(co: CompanyData, type: CompanyAttrType): { value: string; label: string | null } | null {
  const def = COMPANY_ATTR_DEFS[type], row = co as unknown as Record<string, string | null | undefined>;
  const label = (def.primaryLabelColumn && row[def.primaryLabelColumn]) || null, value = row[def.primaryValueColumn] || label;
  return value ? { value, label } : null;
}

/** PURE: what research found about the company, only what there is. */
export function profileOf(co: CompanyData): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ["What they do", co.scopeOfActivity],    ["Site", [co.siteZip, co.siteCity, co.siteStreet].filter(Boolean).join(", ")],
    ["NDT methods", co.ndtMethods.join(", ")], ["Product areas", co.productAreas.map((x) => PRODUCT_AREA[x] ?? x).join(", ")],
    ["Materials", co.materials.map((x) => MATERIAL[x] ?? x).join(", ")], ["Products", co.products.join(", ")],
    ["Inspections", co.inspectionFrequency], ["Own lab", yesNo(co.hasInternalLab)], ["PED", yesNo(co.isPedCompliant)],
    ["Competitors", [co.competitor1, co.competitor2, co.competitor3].filter(Boolean).join(", ")], ["Came from", co.leadSource],
    ["Turnover", ([[2022, co.revenue2022], [2023, co.revenue2023], [2024, co.revenue2024]] as const).filter(([, v]) => v).map(([y, v]) => `${y}: ${new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(Number(v))}`).join(", ")],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}
