import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/report-error";
import { appKeyCtx, json } from "@/lib/corvid-api";

// POST /api/activities (scope activities:write): an outbound email, an inbound reply or a note,
// logged on a person, company or lead. Append-only: this route only ever creates interactions.
const bodySchema = z.object({
  type: z.enum(["email", "reply", "note"]),
  subject: z.string().max(300).optional(),
  body: z.string().min(1).max(10000),
  person_id: z.number().int().optional(),
  company_id: z.number().int().optional(),
  lead_id: z.number().int().optional(),
  occurred_at: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 86_400_000, "in the future").optional(),
  external_id: z.string().max(190).optional(),
}).strict();

const MAP = {
  email: { type: "email", direction: "outbound" },
  reply: { type: "email", direction: "inbound" },
  note: { type: "note", direction: null },
} as const;

export async function POST(request: Request) {
  const auth = await appKeyCtx(request);
  if ("res" in auth) return auth.res;
  const { key } = auth;
  let raw: unknown;
  try { raw = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return json({ error: "Validation failed", details: parsed.error.flatten() }, 400);
  const b = parsed.data;
  if (b.person_id == null && b.company_id == null && b.lead_id == null) {
    return json({ error: "One of person_id, company_id, lead_id is required" }, 400);
  }
  const tenantId = key.tenantId;
  try {
    const personId = b.person_id;
    let companyId = b.company_id;
    const [person, company, lead] = await Promise.all([
      personId != null ? db.person.findFirst({ where: { id: personId, tenantId, deletedAt: null }, select: { id: true } }) : true,
      companyId != null ? db.company.findFirst({ where: { id: companyId, tenantId, deletedAt: null }, select: { id: true } }) : true,
      b.lead_id != null ? db.lead.findFirst({ where: { id: b.lead_id, tenantId }, select: { id: true, companyId: true } }) : true,
    ]);
    if (!person || !company || !lead) return json({ error: "Not found" }, 404);
    // shortcut: the person is not filled from the lead's contact, only the company; add when Corvid needs it.
    if (lead !== true && companyId == null) companyId = lead.companyId ?? undefined;

    const callId = b.external_id ? `${key.appSlug}~act~${b.external_id}` : null;
    const findExisting = () => db.interaction.findFirst({ where: { tenantId, callId }, select: { id: true } });
    if (callId) {
      const existing = await findExisting();
      if (existing) return json({ ok: true, created: false, id: existing.id }, 200);
    }
    const { type, direction } = MAP[b.type];
    let row: { id: number };
    try {
      row = await db.interaction.create({
        data: {
          tenantId, companyId: companyId ?? null, personId: personId ?? null, leadId: b.lead_id ?? null,
          type, direction, notes: b.subject ? `${b.subject}\n\n${b.body}` : b.body,
          occurredAt: b.occurred_at ?? new Date(),
          actorAgentId: key.appSlug, userId: null, callId,
        },
        select: { id: true },
      });
    } catch (err) {
      if (callId && err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const winner = await findExisting();
        if (winner) return json({ ok: true, created: false, id: winner.id }, 200);
      }
      throw err;
    }
    audit("interaction", row.id, "create", null, { type, direction, leadId: b.lead_id ?? null, companyId: companyId ?? null, personId: personId ?? null },
      { tenantId, actor: "agent", actorAgentId: key.appSlug });
    return json({ ok: true, created: true, id: row.id }, 201);
  } catch (err) {
    reportError("api.activities", err, { sourceApp: key.appSlug });
    return json({ error: "Internal error" }, 500);
  }
}
