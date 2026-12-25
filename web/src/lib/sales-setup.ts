import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { cleanValue, missingFor, ownFieldsFrom, ownValues, type FieldOn, type OwnFields } from "./own-fields";
import { rulesFromSettings, type SalesRules } from "./sales-rules";

// What a business set for its own selling, read for the server. The rules themselves are pure: sales-rules.ts and own-fields.ts.

type Client = { tenant: Pick<typeof db.tenant, "findUnique"> };
const settingsOf = async (tenantId: number, client: Client) => (await client.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } }))?.settings;

export const salesRules = async (tenantId: number, client: Client = db): Promise<SalesRules> => rulesFromSettings(await settingsOf(tenantId, client));
export const ownFields = async (tenantId: number, client: Client = db): Promise<OwnFields> => ownFieldsFrom(await settingsOf(tenantId, client));

const TABLE = { opportunity: Prisma.sql`"leads"`, company: Prisma.sql`"companies"` } satisfies Record<FieldOn, Prisma.Sql>;

/** Writes the given fields of one record and leaves every other one as it is, so two people can fill in two fields at once. */
export async function saveOwnValues(tenantId: number, on: FieldOn, id: number, input: Record<string, string>): Promise<{ before: Record<string, string | null>; after: Record<string, string | null> } | { error: string }> {
  const fields = (await ownFields(tenantId))[on];
  const after: Record<string, string | null> = {};
  for (const [key, raw] of Object.entries(input)) {
    const field = fields.find((f) => f.key === key);
    if (!field) return { error: "The fields changed in the meantime. Refresh the page" };
    const v = cleanValue(field, raw);
    if ("error" in v) return v;
    after[key] = v.value || null;
  }
  if (Object.keys(after).length === 0) return { before: {}, after };
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ custom_fields: unknown }[]>`
      SELECT "custom_fields" FROM ${TABLE[on]} WHERE "id" = ${id} AND "tenant_id" = ${tenantId} ${on === "company" ? Prisma.sql`AND "deleted_at" IS NULL` : Prisma.empty} FOR UPDATE`;
    if (rows.length === 0) return { error: on === "company" ? "Company not found" : "Opportunity not found" };
    const all = (rows[0].custom_fields ?? {}) as Record<string, unknown>;
    const old = ownValues(all);
    const own = Object.fromEntries(Object.entries({ ...old, ...after }).filter(([, v]) => v != null));
    const data = { customFields: { ...all, own } as Prisma.InputJsonValue };
    if (on === "company") await tx.company.updateMany({ where: { id, tenantId }, data });
    else await tx.lead.updateMany({ where: { id, tenantId }, data });
    return { before: Object.fromEntries(Object.keys(after).map((k) => [k, old[k] ?? null])), after };
  });
}

/** What this business wants to know before an offer goes to a customer, and is not written down yet. A demo comes before all that.
 *  `named`: the company chosen in the offer form, null for one that is not in the CRM yet; nothing is known about that one. */
export async function missingBeforeOffer(tenantId: number, leadId: number, named?: { companyId: number | null }): Promise<string[]> {
  const settings = await settingsOf(tenantId, db);
  const fields = ownFieldsFrom(settings), rules = rulesFromSettings(settings);
  if (!rules.deciderBeforeOffer && ![...fields.opportunity, ...fields.company].some((f) => f.beforeOffer)) return [];
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId }, select: { customFields: true, company: { select: { customFields: true } }, people: { where: { roles: { has: "decides" } }, take: 1, select: { personId: true } } },
  });
  if (!lead) return [];
  const company = lead.company ?? (named && {
    customFields: named.companyId == null ? null : (await db.company.findFirst({ where: { id: named.companyId, tenantId }, select: { customFields: true } }))?.customFields ?? null,
  });
  return [
    ...missingFor(fields.opportunity, ownValues(lead.customFields)),
    ...(company ? missingFor(fields.company, ownValues(company.customFields)).map((l) => `${l} (company)`) : []),
    ...(rules.deciderBeforeOffer && company && lead.people.length === 0 ? ["who decides"] : []),
  ];
}
