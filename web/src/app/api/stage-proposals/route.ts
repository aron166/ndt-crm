import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { serializeDates } from "@/lib/serialize";
import { reportError } from "@/lib/report-error";
import { dealStageError } from "@/lib/deals/service";
import { appKeyCtx, json, pagedQuerySchema, pageEnvelope } from "@/lib/corvid-api";

// /api/stage-proposals (scope stage-proposals): an app PROPOSES a deal stage move. It never moves
// the deal; a CRM user accepts or rejects on /deals/proposals.
const bodySchema = z.object({
  deal_id: z.number().int(),
  to_stage_id: z.number().int(),
  reason: z.string().max(1000).optional(),
  external_id: z.string().max(190).optional(),
}).strict();

const empty = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const querySchema = pagedQuerySchema.extend({
  deal_id: z.preprocess(empty, z.coerce.number().int().optional()),
  status: z.preprocess(empty, z.enum(["pending", "accepted", "rejected"]).optional()),
  external_id: z.preprocess(empty, z.string().max(190).optional()),
});

const select = { id: true, dealId: true, fromStageId: true, toStageId: true, reason: true, status: true, externalId: true, createdAt: true, decidedAt: true, decisionNote: true } as const;

export async function POST(request: Request) {
  const auth = await appKeyCtx(request);
  if ("res" in auth) return auth.res;
  const { key } = auth;
  let raw: unknown;
  try { raw = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return json({ error: "Validation failed", details: parsed.error.flatten() }, 400);
  const b = parsed.data;
  const tenantId = key.tenantId;
  try {
    const err = await dealStageError(tenantId, b.deal_id, b.to_stage_id);
    if (err) return json({ error: err }, 400);
    const deal = await db.deal.findFirst({ where: { id: b.deal_id, tenantId }, select: { stageId: true } });
    if (!deal) return json({ error: "Deal nem található" }, 400);
    if (deal.stageId === b.to_stage_id) return json({ error: "The deal is already in that stage" }, 400);

    const findExisting = () => db.dealStageProposal.findFirst({
      where: {
        tenantId,
        OR: [
          { dealId: b.deal_id, toStageId: b.to_stage_id, status: "pending" },
          ...(b.external_id ? [{ proposedBy: key.appSlug, externalId: b.external_id }] : []),
        ],
      },
      select,
    });
    const existing = await findExisting();
    if (existing) return json({ ok: true, created: false, proposal: serializeDates(existing) }, 200);
    try {
      const row = await db.dealStageProposal.create({
        data: {
          tenantId, dealId: b.deal_id, fromStageId: deal.stageId, toStageId: b.to_stage_id,
          reason: b.reason ?? null, status: "pending", proposedBy: key.appSlug, externalId: b.external_id ?? null,
        },
        select,
      });
      return json({ ok: true, created: true, proposal: serializeDates(row) }, 201);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const winner = await findExisting();
        if (winner) return json({ ok: true, created: false, proposal: serializeDates(winner) }, 200);
      }
      throw e;
    }
  } catch (e) {
    reportError("api.stage-proposals", e, { sourceApp: key.appSlug });
    return json({ error: "Internal error" }, 500);
  }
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
