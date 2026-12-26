import { db } from "@/lib/db";
import { COMPANY_ATTR_DEFS } from "@/lib/companies/attributes";
import { COMPANY_STATE } from "./states";
import type { CompanyFacets } from "./filter-groups";

/** What can be chosen in the filters: fixed lists come from the config, the rest is what this business really has. */
export async function loadFacets(tenantId: number): Promise<CompanyFacets> {
  const base = { tenantId, deletedAt: null };
  const [industries, teaors, counties] = await Promise.all([
    db.company.findMany({ where: { ...base, industryCode: { not: null } }, distinct: ["industryCode"], select: { industryCode: true, industryEn: true }, orderBy: { industryCode: "asc" } }),
    // From company_attributes, the same source the filter reads, so a company's second code can be chosen too.
    db.companyAttribute.findMany({ where: { tenantId, attrType: "teaor", validTo: null }, distinct: ["value"], select: { value: true, label: true }, orderBy: { value: "asc" }, take: 300 }),
    db.company.findMany({ where: { ...base, county: { not: null } }, distinct: ["county"], select: { county: true }, orderBy: { county: "asc" } }),
  ]);
  // The name leads, its code stands muted behind it.
  const named = (code: string | null, name: string | null | undefined) => (code ? [{ value: code, label: name?.trim() || code, hint: name?.trim() ? code : undefined }] : []);
  const fixed = (type: keyof typeof COMPANY_ATTR_DEFS) => (COMPANY_ATTR_DEFS[type].options ?? []).map((o) => ({ value: o.value, label: o.label }));
  return {
    industry: industries.flatMap((r) => named(r.industryCode, r.industryEn)),
    teaor: teaors.flatMap((r) => named(r.value, r.label)),
    county: counties.flatMap((r) => named(r.county, null)),
    warmth: fixed("warmth"), accountType: fixed("account_type"), status: fixed("status"),
    pipelineStatus: Object.entries(COMPANY_STATE).map(([value, { label }]) => ({ value, label })),
  };
}
