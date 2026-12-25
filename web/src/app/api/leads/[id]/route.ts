import { OWN } from "@/lib/own-fields";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { reportError } from "@/lib/report-error";
import { audit } from "@/lib/audit";
import { serializeDates } from "@/lib/serialize";
import { json, leadApiCtx, parseLeadId, readJson, leadPatchSchema, LEAD_API_SELECT, toApiLead } from "@/lib/leads/api";
import { asActor } from "@/lib/leads/actor-stamp";
import { matchLostReason } from "@/lib/leads/lifecycle";
import { proposeLost } from "@/lib/leads/proposals";
import { changeLeadStatus, setLeadOutcome, assignLead, setLeadQualification } from "@/lib/leads/service";

type Params = { params: Promise<{ id: string }> };

/** GET /api/leads/:id — lead + person + company + recent interactions + open tasks. */
export async function GET(request: Request, { params }: Params) {
  const auth = await leadApiCtx(request);
  if ("res" in auth) return auth.res;
  const id = parseLeadId((await params).id);
  if (id == null) return json({ error: "Invalid id" }, 400);
  const { tenantId } = auth.ctx;

  const found = await db.lead.findFirst({ where: { id, tenantId }, select: LEAD_API_SELECT });
  const lead = found && toApiLead(found);
  if (!lead) return json({ error: "Not found" }, 404);

  const [interactions, openTasks] = await Promise.all([
    db.interaction.findMany({
      where: { tenantId, leadId: id },
      select: { id: true, type: true, direction: true, outcome: true, notes: true, occurredAt: true, userId: true },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    db.task.findMany({
      where: { tenantId, leadId: id, status: { in: ["created", "in_progress"] } },
      select: { id: true, title: true, type: true, status: true, dueDate: true, assignedToId: true },
      orderBy: { dueDate: "asc" },
      take: 20,
    }),
  ]);
  return json({ ok: true, lead: serializeDates({ ...lead, interactions, openTasks }) });
}

/** PATCH /api/leads/:id — status | outcome (+lost_reason) | assigned_to_id | custom_fields / qualification merge. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await leadApiCtx(request);
  if ("res" in auth) return auth.res;
  const id = parseLeadId((await params).id);
  if (id == null) return json({ error: "Invalid id" }, 400);
  const { ctx } = auth;

  const raw = await readJson(request);
  if (raw instanceof Response) return raw;
  const parsed = leadPatchSchema.safeParse(raw);
  if (!parsed.success) return json({ error: "Validation failed", details: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const exists = await db.lead.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { outcome: true } });
  if (!exists) return json({ error: "Not found" }, 404);

  // An app may only ask to close an open lead (proposals.ts). Asked again the same day it is the same question.
  const asks = exists.outcome === "open" && (body.status === "lost" || body.outcome === "lost");
  try {
    // Order matters: assign + custom fields first (cheap), then status, then
    // outcome last, so a bad status 400s first ("won" is refused: a person accepts an offer).
    if (body.assigned_to_id !== undefined) {
      const r = await assignLead(id, body.assigned_to_id, ctx);
      if ("error" in r) return json({ error: r.error }, 400);
    }
    if (body.custom_fields) {
      const patch = body.custom_fields;
      // Read again under the lock: the Explee sync writes here too, and neither may lose the other's part.
      const { before, merged } = await asActor({ userId: null, agentId: ctx.actorAgentId }, async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "leads" WHERE "id" = ${id} AND "tenant_id" = ${ctx.tenantId} FOR UPDATE`;
        const before = ((await tx.lead.findFirst({ where: { id, tenantId: ctx.tenantId }, select: { customFields: true } }))?.customFields ?? {}) as Record<string, unknown>;
        const merged: Record<string, unknown> = { ...before };
        for (const [k, v] of Object.entries(patch)) {
          if (k === OWN) continue; // the fields of the business are filled in by a person
          if (v === null) delete merged[k]; else merged[k] = v;
        }
        await tx.lead.updateMany({ where: { id, tenantId: ctx.tenantId }, data: { customFields: merged as Prisma.InputJsonValue } });
        return { before, merged };
      });
      audit("lead", id, "update", { customFields: before }, { customFields: merged },
        { tenantId: ctx.tenantId, actor: "agent", actorAgentId: ctx.actorAgentId });
    }
    if (body.qualification) {
      const r = await setLeadQualification(id, body.qualification, ctx);
      if ("error" in r) return json({ error: r.error }, 400);
    }
    if (asks) {
      await proposeLost({
        tenantId: ctx.tenantId, leadId: id, reason: body.lost_code ?? matchLostReason(body.lost_reason) ?? "other",
        by: ctx.actorAgentId ?? "app", signalId: `api~${new Date().toISOString().slice(0, 10)}`,
        note: body.lost_note ?? (matchLostReason(body.lost_reason) ? null : body.lost_reason),
      });
    }
    if (body.status !== undefined && !(asks && body.status === "lost")) {
      const r = await changeLeadStatus(id, body.status, ctx, {
        event: body.event, nextAction: body.next_action, nextDue: body.next_due, offerType: body.offer_type,
        lostReason: body.lost_code, lostNote: body.lost_note, recallReason: body.recall_reason, recallDate: body.recall_date,
      });
      if ("error" in r) return json({ error: r.error }, 400);
    }
    if (body.outcome !== undefined && !(asks && body.outcome === "lost")) {
      const r = await setLeadOutcome(id, body.outcome, ctx, body.lost_reason);
      if ("error" in r) return json({ error: r.error }, 400);
    }
  } catch (err) {
    reportError("api.leads.patch", err, { leadId: id, sourceApp: ctx.actorAgentId });
    return json({ error: "Internal error" }, 500);
  }

  const lead = await db.lead.findFirst({ where: { id, tenantId: ctx.tenantId }, select: LEAD_API_SELECT });
  return json({ ok: true, lead: serializeDates(lead && toApiLead(lead)), ...(asks ? { proposed: "lost" } : {}) });
}
