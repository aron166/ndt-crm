import { z } from "zod";
import { db } from "@/lib/db";
import { serializeDates } from "@/lib/serialize";
import { appKeyCtx, json, pagedQuerySchema, pageEnvelope, domainOf } from "@/lib/corvid-api";

// GET /api/companies (scope companies:read): the tenant's companies, oldest change first so a
// syncing client can page through with updated_since. Offset paging: a row changed mid-sync moves to the
// end and can shift the page boundary, so clients re-sync with an overlap (updated_since = last max minus 1 hour,
// upsert by id). Soft-deleted companies are not returned, so deletions do not propagate.
const querySchema = pagedQuerySchema.extend({
  q: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().min(2).max(100).optional()),
});

export async function GET(request: Request) {
  const auth = await appKeyCtx(request);
  if ("res" in auth) return auth.res;
  const q = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return json({ error: "Validation failed", details: q.error.flatten() }, 400);
  const { page, page_size, updated_since, q: search } = q.data;
  const where = {
    tenantId: auth.key.tenantId,
    deletedAt: null,
    ...(updated_since ? { updatedAt: { gte: updated_since } } : {}),
    ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}),
  };
  const [rows, total] = await Promise.all([
    db.company.findMany({
      where,
      select: { id: true, name: true, website: true, vatNumber: true, euVatNumber: true, city: true, country: true, status: true, accountType: true, updatedAt: true },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * page_size,
      take: page_size,
    }),
    db.company.count({ where }),
  ]);
  const items = rows.map((c) => ({ ...c, domain: domainOf(c.website) }));
  return json(pageEnvelope(serializeDates(items), total, page, page_size));
}
