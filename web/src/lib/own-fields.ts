// PURE, safe for client components. The fields a business adds for itself (V2 spec-changes, rule 2), on opportunities and companies.
// What they are is in tenants.settings.ownFields; what was written in them is in custom_fields.own of the record.
import { z } from "zod";

export const OWN_FIELDS_KEY = "ownFields";
/** The one key inside custom_fields that is ours: no app writes there. */
export const OWN = "own";
export const MAX_FIELDS = 20;
export const TEXT_MAX = 500;

export const FIELD_ON = ["opportunity", "company"] as const;
export type FieldOn = (typeof FIELD_ON)[number];
export const FIELD_TYPES = ["text", "number", "date", "choice", "yes_no"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: "Text", number: "Number", date: "Date", choice: "One from a list", yes_no: "Yes or no" };

export interface OwnField { key: string; label: string; type: FieldType; options: string[]; /** An offer waits for it. */ beforeOffer: boolean }
export type OwnFields = Record<FieldOn, OwnField[]>;
/** Always text: a number as written, a day as 2026-05-01, yes or no. */
export type OwnValues = Record<string, string>;

const fieldSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,60}$/),
  label: z.string().trim().min(1, "Give the field a name").max(60, "The name is too long"),
  type: z.enum(FIELD_TYPES, "Choose what kind of field it is"),
  options: z.array(z.string().trim().min(1).max(80, "A choice is too long")).max(30, "At most 30 choices").default([]),
  beforeOffer: z.boolean().default(false),
});

export function ownFieldsFrom(settings: unknown): OwnFields {
  const raw = (settings as Record<string, unknown> | null)?.[OWN_FIELDS_KEY] as Partial<Record<FieldOn, unknown>> | null | undefined;
  const read = (on: FieldOn) => (Array.isArray(raw?.[on]) ? raw[on] : []).flatMap((f) => { const r = fieldSchema.safeParse(f); return r.success ? [r.data] : []; }).slice(0, MAX_FIELDS);
  return { opportunity: read("opportunity"), company: read("company") };
}

/** "Mérés helye" is meres_helye. The same name gives the same key, so a field that is added again finds what was written in it. */
export function fieldKey(label: string): string {
  return label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "field";
}

export interface FieldInput { key?: string | null; label: string; type: FieldType; options?: string[]; beforeOffer?: boolean }

/** The list with this field added, or changed when it has a key. The kind of a field stays: what is written in it would no longer fit. */
export function withField(fields: OwnField[], input: FieldInput): { fields: OwnField[] } | { error: string } {
  const old = input.key ? fields.find((f) => f.key === input.key) : undefined;
  if (input.key && !old) return { error: "This field is gone. Refresh the page" };
  const options = [...new Set((input.options ?? []).map((o) => o.trim()).filter(Boolean))];
  const parsed = fieldSchema.safeParse({ ...input, key: old?.key ?? fieldKey(input.label ?? ""), type: old?.type ?? input.type, options });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const field = { ...parsed.data, options: parsed.data.type === "choice" ? parsed.data.options : [] };
  if (field.type === "choice" && field.options.length < 2) return { error: "Give at least two choices" };
  const same = (f: OwnField) => f !== old && fieldKey(f.label) === fieldKey(field.label);
  if (fields.some(same)) return { error: "There is a field with this name already" };
  // A renamed field keeps its key, so its old name can be free while the key is not.
  if (!old) for (let n = 2, first = field.key; fields.some((f) => f.key === field.key); n++) field.key = `${first}_${n}`;
  if (old) return { fields: fields.map((f) => (f === old ? field : f)) };
  if (fields.length >= MAX_FIELDS) return { error: `At most ${MAX_FIELDS} fields` };
  return { fields: [...fields, field] };
}

export function ownValues(customFields: unknown): OwnValues {
  const own = (customFields as Record<string, unknown> | null)?.[OWN];
  if (!own || typeof own !== "object") return {};
  return Object.fromEntries(Object.entries(own).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
}

/** What was typed, as it is stored; "" clears it. */
export function cleanValue(f: OwnField, raw: string): { value: string } | { error: string } {
  const v = raw.trim();
  if (v === "") return { value: "" };
  switch (f.type) {
    case "number": {
      const n = v.replace(/\s/g, "").replace(",", ".");
      return /^-?\d{1,15}(\.\d{1,6})?$/.test(n) ? { value: n } : { error: `${f.label}: write a number` };
    }
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v) ? { value: v } : { error: `${f.label}: choose a day` };
    case "choice": return f.options.includes(v) ? { value: v } : { error: `${f.label}: choose one from the list` };
    case "yes_no": return v === "yes" || v === "no" ? { value: v } : { error: `${f.label}: yes or no` };
    default: return v.length <= TEXT_MAX ? { value: v } : { error: `${f.label}: at most ${TEXT_MAX} characters` };
  }
}

/** Written while the field was of another kind: shown as it is, and not an answer. A choice taken off the list was one. */
const fits = (f: OwnField, v: string) => f.type === "choice" || !("error" in cleanValue(f, v));

export function showValue(f: OwnField, v: string): string {
  if (!fits(f, v)) return v;
  if (f.type === "yes_no") return v === "yes" ? "Yes" : "No";
  if (f.type === "date") return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(v));
  if (f.type === "number") return new Intl.NumberFormat("en-GB", { maximumFractionDigits: 6 }).format(Number(v));
  return v;
}

/** The names an offer still waits for. */
export const missingFor = (fields: OwnField[], values: OwnValues): string[] => fields.filter((f) => f.beforeOffer && !(values[f.key] && fits(f, values[f.key]))).map((f) => f.label);
