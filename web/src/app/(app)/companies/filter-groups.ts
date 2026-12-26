import type { CompanyFilters } from "@/lib/companies/filters";

export interface FacetOption {
  value: string;
  label: string;
  /** Muted behind the label: the TEÁOR code of a name. */
  hint?: string;
}
export type FacetKey = "industry" | "teaor" | "county" | "warmth" | "accountType" | "status" | "pipelineStatus";
export type CompanyFacets = Record<FacetKey, FacetOption[]>;

/** What a company list is filtered by, in the order of the panel, and the name of each in the address. */
export const GROUPS: { key: FacetKey; param: string; label: string }[] = [
  { key: "industry", param: "industry", label: "Industry" },
  { key: "teaor", param: "teaor", label: "TEÁOR" },
  { key: "county", param: "county", label: "County" },
  { key: "warmth", param: "warmth", label: "Warmth" },
  { key: "accountType", param: "accountType", label: "Category" },
  { key: "status", param: "status", label: "Status" },
  { key: "pipelineStatus", param: "pipeline_status", label: "State" },
];

export interface ActiveChip { param: string; /** Nothing: the whole filter goes. */ value?: string; label: string }

/** PURE: the filters that are on, each with its name, to take them off one by one. The search stands in its own field. */
export function activeChips(f: CompanyFilters, facets: CompanyFacets): ActiveChip[] {
  return [
    ...GROUPS.flatMap(({ key, param }) => (f[key] ?? []).map((v) => ({ param, value: v, label: facets[key].find((o) => o.value === v)?.label ?? v }))),
    ...(f.includeFA ? [{ param: "fa", label: "With companies in liquidation" }] : []),
  ];
}

/** PURE: an address without one value of one filter. Both ways of writing a list are read: repeated and with commas. */
export function without(query: string, chip: ActiveChip): string {
  const params = new URLSearchParams(query);
  const rest = chip.value === undefined ? [] : valuesOf(params, chip.param).filter((v) => v !== chip.value);
  params.delete(chip.param);
  if (rest.length > 0) params.set(chip.param, rest.join(","));
  params.delete("page");
  return params.toString();
}

export const valuesOf = (params: URLSearchParams, param: string) => params.getAll(param).flatMap((raw) => raw.split(",")).map((v) => v.trim()).filter(Boolean);
