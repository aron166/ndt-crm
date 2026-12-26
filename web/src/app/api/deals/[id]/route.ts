import { db } from "@/lib/db";
import { serializeDates } from "@/lib/serialize";
import { json, leadApiCtx, parseLeadId } from "@/lib/leads/api";
import { DEAL_API_SELECT, DEALS_GONE } from "@/lib/deals/api";

type Params = { params: Promise<{ id: string }> };

async function load(tenantId: number, id: number) {
  const deal = await db.deal.findFirst({
    where: { id, tenantId },
    select: {
      ...DEAL_API_SELECT,
      pipeline: {
        select: {
          name: true,
          stages: { select: { id: true, name: true, position: true, isTerminalWon: true, isTerminalLost: true }, orderBy: { position: "asc" } },
          customFields: { select: { key: true, label: true, type: true, options: true }, orderBy: { position: "asc" } },
        },
      },
    },
  });
  return deal ? serializeDates({ ...deal, value: deal.value != null ? Number(deal.value) : null }) : null;
}

/** GET /api/deals/:id: the deal, its pipeline's stages and custom fields. */
export async function GET(request: Request, { params }: Params) {
  const auth = await leadApiCtx(request);
  if ("res" in auth) return auth.res;
  const id = parseLeadId((await params).id);
  if (id == null) return json({ error: "Invalid id" }, 400);
  const deal = await load(auth.ctx.tenantId, id);
  if (!deal) return json({ error: "Not found" }, 404);
  return json({ ok: true, deal });
}

/** Jobs come from accepted offers now: the old ones are read only. */
export async function PATCH(request: Request) {
  const auth = await leadApiCtx(request);
  if ("res" in auth) return auth.res;
  return json({ error: DEALS_GONE }, 410);
}
