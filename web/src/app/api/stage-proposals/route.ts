import { z } from "zod";
import { db } from "@/lib/db";
import { serializeDates } from "@/lib/serialize";
import { DEALS_GONE } from "@/lib/deals/api";
import { appKeyCtx, json, pagedQuerySchema, pageEnvelope } from "@/lib/corvid-api";

// /api/stage-proposals (scope stage-proposals): the stage moves an app proposed for the old deals. Read only.
const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const querySchema = pagedQuerySchema.extend({
  deal_id: z.preprocess(empty, z.coerce.number().int().optional()),
  status: z.preprocess(empty, z.enum(["pending", "accepted", "rejected"]).optional()),
  external_id: z.preprocess(empty, z.string().max(190).optional()),
});

const select = { id: true, dealId: true, fromStageId: true, toStageId: true, reason: true, status: true, externalId: true, createdAt: true, decidedAt: true, decisionNote: true } as const;

/** Jobs come from accepted offers now: no new proposals. */
export async function POST(request: Request) {
  const auth = await appKeyCtx(request);
  if ("res" in auth) return auth.res;
  return json({ error: DEALS_GONE }, 410);
}

export async function GET(request: Request) {
  const auth = await appKeyCtx(request);
  if ("res" in auth) return auth.res;
  const { key } = auth;
  const q = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success) return json({ error: "Validation failed", details: q.error.flatten() }, 400);
  const { page, page_size, deal_id, status, external_id } = q.data;
  const where = {
    tenantId: key.tenantId, proposedBy: key.appSlug,
    ...(deal_id != null ? { dealId: deal_id } : {}),
    ...(status ? { status } : {}),
    ...(external_id ? { externalId: external_id } : {}),
  };
  const [rows, total] = await Promise.all([
    db.dealStageProposal.findMany({ where, select, orderBy: { id: "desc" }, skip: (page - 1) * page_size, take: page_size }),
    db.dealStageProposal.count({ where }),
  ]);
  return json(pageEnvelope(serializeDates(rows) as unknown[], total, page, page_size));
}
