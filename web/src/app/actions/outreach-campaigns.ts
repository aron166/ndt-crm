"use server";

import { en } from "@/lib/en";
import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { resolveDraftRecipient } from "@/lib/outreach/recipient";
import { isAddressSuppressed, isSuppressed, loadSuppressionSet, SUPPRESSED_ERROR } from "@/lib/suppression";
import { gateDraft, gateOn, templatesForCampaign, templatesForCampaigns, templateIsStale } from "@/lib/outreach/template";
import { audit } from "@/lib/audit";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { reportError } from "@/lib/report-error";
import { advanceOnSent, campaignSendBlock } from "@/lib/campaigns/service";
import { threadKeyFor, MAX_STEP, type DraftStatus } from "@/lib/outreach/drafts";
import { scheduleNextTouch } from "@/lib/outreach/schedule";
import {
  markRepliedSchema, markSentSchema, MANUAL_SENDABLE_STATUSES,
  buildFunnel, type CampaignFunnel, type ReplyType,
} from "@/lib/outreach/campaign";
import { recordDraftReply } from "@/lib/outreach/record-reply";
import { campaignBySlug, resolveAudience } from "@/lib/outreach/registry";
import { countAudience } from "@/lib/marketing/audience-query";
import { CALLABLE_STATUSES } from "@/lib/outreach/queue";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

// Campaign tracking (Kai/Áron P0, 2026-09-17). Round one is sent BY HAND from
// Gmail; these actions are how the CRM is told. Every action checks the CRM
// user itself — the proxy's login redirect is not an authorization check.

type Fail = { ok: false; error: string };

async function requireUser(): Promise<{ userId: number } | Fail> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  return userId == null ? { ok: false, error: NOT_A_CRM_USER } : { userId };
}

/** The two senders (and anyone else who is a CRM user) for the sender pickers. */
export async function listSenders(): Promise<{ id: number; name: string }[]> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return [];
  return db.user.findMany({
    where: { ...worksInTenant(tenantId), passwordHash: "supabase-auth" },
    select: { id: true, name: true },
    orderBy: { id: "asc" },
  });
}

/**
 * Assign sender (whose Gmail) and/or wave to every touch of one company in one
 * campaign. Sent rows keep their sender — history is not rewritten.
 */
export async function setCampaignTarget(input: {
  campaign: string; companyId: number; senderUserId?: number | null; wave?: number | null;
}): Promise<{ ok: true; count: number } | Fail> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return me;
  const parsed = z.object({
    campaign: z.string().trim().min(1).max(80),
    companyId: z.number().int().positive(),
    senderUserId: z.number().int().positive().nullable().optional(),
    wave: z.number().int().min(1).max(52).nullable().optional(),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid data" };
  const { campaign, companyId, senderUserId, wave } = parsed.data;

  if (senderUserId != null) {
    const u = await db.user.findFirst({ where: { id: senderUserId, ...worksInTenant(tenantId) }, select: { id: true } });
    if (!u) return { ok: false, error: "User not found" };
  }
  const data: { senderUserId?: number | null; wave?: number | null } = {};
  if (senderUserId !== undefined) data.senderUserId = senderUserId;
  if (wave !== undefined) data.wave = wave;
  if (Object.keys(data).length === 0) return { ok: true, count: 0 };

  const where = { tenantId, campaign, companyId, status: { in: ["draft", "approved", "failed"] } };
  const rows = await db.emailDraft.findMany({ where, select: { id: true, senderUserId: true, wave: true } });
  if (rows.length === 0) return { ok: true, count: 0 };
  await db.emailDraft.updateMany({ where: { ...where, id: { in: rows.map((r) => r.id) } }, data });
  for (const r of rows) {
    audit("email_draft", r.id, "update", { senderUserId: r.senderUserId, wave: r.wave }, data, { tenantId });
  }
  revalidatePath("/outreach");
  return { ok: true, count: rows.length };
}

/**
 * "Kézzel elküldve": the touch left a Gmail inbox. Claims the row with one
 * conditional UPDATE (same guard as sendDraft — a double click finds nothing
 * left to claim), logs the outbound email Interaction, stamps the thread key the
 * reply intake matches on, and schedules the next touch.
 */
export async function markDraftSentManually(
  input: z.input<typeof markSentSchema>,
): Promise<{ ok: true; nextDueAt: string | null } | Fail> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return me;
  const parsed = markSentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid data" };
  const { draftId, externalThreadId } = parsed.data;

  const row = await db.emailDraft.findFirst({ where: { id: draftId, tenantId } });
  if (!row) return { ok: false, error: "Draft not found" };
  if (await isAddressSuppressed(tenantId, await resolveDraftRecipient(tenantId, row))) return { ok: false, error: en(SUPPRESSED_ERROR) };
  if (!MANUAL_SENDABLE_STATUSES.includes(row.status as DraftStatus)) {
    return { ok: false, error: "Approve it first, or this touch has already gone" };
  }

  // §6b: a step whose template exists but is not approved cannot be booked as
  // sent, the same gate the copy button and the Resend path use.
  const gate = await gateDraft(tenantId, row.campaign, row.step);
  if (!gate.ok) return { ok: false, error: en(gate.error) };

  // Same rule as the Resend path: no unsubscribe line, no cold email. The copy
  // button appends it; this refuses to book a send while none is configured.
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const footer = (tenant?.settings as Record<string, unknown> | null)?.outreachFooter;
  if (typeof footer !== "string" || !footer.trim()) {
    return { ok: false, error: "Unsubscribe footer missing: fill it in under settings" };
  }
  const blocked = await campaignSendBlock(tenantId, row.campaign);
  if (blocked) return { ok: false, error: en(blocked) };

  const now = new Date();
  const lead = await db.lead.findFirst({
    where: { tenantId, companyId: row.companyId, campaign: row.campaign },
    select: { id: true },
  });

  const nextDueAt = await db.$transaction(async (tx) => {
    const claim = await tx.emailDraft.updateMany({
      where: { id: draftId, tenantId, status: { in: MANUAL_SENDABLE_STATUSES } },
      data: {
        status: "sent", sentAt: now, sentVia: "manual",
        senderUserId: row.senderUserId ?? me.userId,
        threadKey: row.threadKey ?? threadKeyFor(row.campaign, row.companyId),
        ...(externalThreadId ? { externalThreadId } : {}),
        lastError: null,
      },
    });
    if (claim.count === 0) return undefined;

    await tx.interaction.create({
      data: {
        tenantId, companyId: row.companyId, personId: row.personId, leadId: lead?.id ?? null,
        userId: row.senderUserId ?? me.userId,
        type: "email", direction: "outbound", outcome: "sent",
        notes: `${row.subject}\n\n(${row.campaign} · ${row.step}. érintés · kézzel, Gmail)`,
        occurredAt: now, campaign: row.campaign,
      },
    });
    await tx.company.updateMany({
      where: { id: row.companyId, tenantId },
      data: { lastInteractionDate: now },
    });

    return scheduleNextTouch(tx, row, now);
  });
  if (nextDueAt === undefined) {
    revalidatePath("/outreach");
    return { ok: false, error: "This touch has already been recorded" };
  }

  audit("email_draft", draftId, "update", { status: row.status },
    { status: "sent", sentVia: "manual", externalThreadId: externalThreadId ?? null, nextDueAt: nextDueAt?.toISOString() ?? null },
    { tenantId });
  // A campaign e-mail step's draft went out by hand: its member moves on in the sequence (item 4).
  await advanceOnSent({ tenantId, userId: me.userId }, row.campaign, row.companyId, row.step)
    .catch((err) => reportError("outreach.markSent.campaignAdvance", err, { draftId }));
  revalidatePath("/outreach");
  return { ok: true, nextDueAt: nextDueAt?.toISOString() ?? null };
}

/**
 * "Válasz jött": the prospect answered a hand-sent touch. Goes through the SAME
 * reply intake as the API (ingestLead with the draft key): one lead per thread,
 * the draft flips to `replied`, the remaining touches are cancelled.
 */
export async function markDraftReplied(
  input: { draftId: number; replyType: ReplyType; note?: string },
): Promise<{ ok: true; leadId: number; deduped: boolean } | Fail> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return me;
  const parsed = markRepliedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid data" };
  const { draftId, replyType, note } = parsed.data;
  const res = await recordDraftReply(tenantId, { draftId, replyType, note, appSlug: "crm-ui" });
  if (res.ok) {
    revalidatePath("/outreach");
    revalidatePath("/leads");
  }
  return res.ok ? res : { ...res, error: en(res.error) };
}

export interface DueTouch {
  draftId: number;
  companyId: number;
  companyName: string;
  personName: string | null;
  toEmail: string | null;
  campaign: string;
  wave: number | null;
  step: number;
  subject: string;
  status: string;
  dueAt: string;
  senderUserId: number | null;
  /** §6b: null when copy/send is allowed; else the reason the server will refuse it. */
  templateBlockedReason: string | null;
}

/**
 * Touches due by the end of today (overdue included), not yet sent. Replied /
 * cancelled rows never appear: a reply cancels the rest of the sequence.
 * A company that already answered is excluded even if a row escaped that.
 */
export async function getDueTouches(campaign?: string): Promise<DueTouch[]> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return [];
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const rows = await db.emailDraft.findMany({
    where: {
      tenantId,
      status: { in: ["draft", "approved", "failed"] },
      dueAt: { lte: endOfToday },
      ...(campaign ? { campaign } : {}),
    },
    orderBy: [{ senderUserId: "asc" }, { dueAt: "asc" }, { step: "asc" }],
    select: {
      id: true, companyId: true, campaign: true, wave: true, step: true, subject: true,
      status: true, dueAt: true, senderUserId: true, toEmail: true, personId: true,
      company: { select: { name: true } },
      person: { select: { firstName: true, lastName: true } },
    },
  });
  const answered = await db.emailDraft.findMany({
    where: {
      tenantId, status: "replied",
      companyId: { in: [...new Set(rows.map((r) => r.companyId))] },
    },
    select: { companyId: true, campaign: true },
  });
  const answeredKey = new Set(answered.map((a) => `${a.campaign}:${a.companyId}`));

  const suppressed = await loadSuppressionSet(tenantId);
  const visible: typeof rows = [];
  for (const r of rows) {
    if (answeredKey.has(`${r.campaign}:${r.companyId}`)) continue;
    // ponytail: one lookup per row; batch when the due list is hundreds
    if (isSuppressed(await resolveDraftRecipient(tenantId, r), suppressed)) continue;
    visible.push(r);
  }

  // §6b: ONE query for every campaign on this screen, never one per row.
  const templatesByCampaign = await templatesForCampaigns(
    tenantId,
    [...new Set(visible.map((r) => r.campaign))],
  );

  return visible.map((r) => {
    const gate = gateOn(templatesByCampaign.get(r.campaign)?.get(r.step) ?? null);
    return {
      draftId: r.id,
      companyId: r.companyId,
      companyName: r.company.name,
      personName: r.person ? `${r.person.lastName} ${r.person.firstName}`.trim() : null,
      toEmail: r.toEmail,
      campaign: r.campaign,
      wave: r.wave,
      step: r.step,
      subject: r.subject,
      status: r.status,
      dueAt: r.dueAt!.toISOString(),
      senderUserId: r.senderUserId,
      templateBlockedReason: gate.ok ? null : en(gate.error),
    };
  });
}

/** Every campaign key the CRM has seen — drafts, leads and tagged interactions. */
export async function listCampaignKeys(): Promise<string[]> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return [];
  const [d, l, i, c] = await Promise.all([
    db.emailDraft.findMany({ where: { tenantId }, distinct: ["campaign"], select: { campaign: true } }),
    db.lead.findMany({ where: { tenantId, campaign: { not: null } }, distinct: ["campaign"], select: { campaign: true } }),
    db.interaction.findMany({ where: { tenantId, campaign: { not: null } }, distinct: ["campaign"], select: { campaign: true } }),
    // A campaign created in the UI has a slug before any draft/lead/interaction
    // ever names it - without this a fresh campaign would be invisible in the
    // dashboard picker until the first touch went out. Archived ones don't
    // clutter a picker meant for active outreach.
    db.campaign.findMany({ where: { tenantId, isArchived: false }, select: { slug: true } }),
  ]);
  return [...new Set([...d, ...l, ...i].map((r) => r.campaign!).filter(Boolean).concat(c.map((r) => r.slug)))].sort();
}

export interface CampaignStats extends CampaignFunnel {
  campaign: string;
  waves: number[];
  targetsTotal: number;
  /** Live size of the campaign's target segment, null when it has none. */
  audienceTotal: number | null;
}

/**
 * The dashboard. All numbers are computed from rows on every request.
 * Filters: sender = companies whose touches go from that inbox, OR (for the
 * non-email campaign) leads assigned to / interactions logged by that user.
 * Wave = companies in that wave (email campaigns only).
 */
export async function getCampaignStats(input: {
  campaign: string; senderUserId?: number | null; wave?: number | null;
}): Promise<CampaignStats | Fail> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return me;
  const parsed = z.object({
    campaign: z.string().trim().min(1).max(80),
    senderUserId: z.number().int().positive().nullable().optional(),
    wave: z.number().int().min(1).max(52).nullable().optional(),
  }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid data" };
  const { campaign, senderUserId, wave } = parsed.data;

  const allDrafts = await db.emailDraft.findMany({
    where: { tenantId, campaign },
    select: { companyId: true, step: true, status: true, sentAt: true, replyType: true, senderUserId: true, wave: true },
  });
  const waves = [...new Set(allDrafts.map((d) => d.wave).filter((w): w is number => w != null))].sort((a, b) => a - b);

  const drafts = allDrafts.filter((d) =>
    (senderUserId == null || d.senderUserId === senderUserId) && (wave == null || d.wave === wave));
  const scoped = senderUserId != null || wave != null;
  const companyIds = [...new Set(drafts.map((d) => d.companyId))];

  // Scope leads/interactions to the filtered companies. The ownership fallback
  // (lead assignee / who logged the call) applies ONLY to a campaign with no
  // drafts at all — the phone-only one. ponytail: in an email campaign a lead or
  // call on a company with no draft counts in the unfiltered total only, so the
  // filtered views can add up to LESS than the total (never more).
  const phoneOnly = allDrafts.length === 0;
  const scope = !scoped
    ? {}
    : phoneOnly
      ? (senderUserId != null && wave == null ? { owner: senderUserId } : { none: true })
      : { companies: companyIds };
  const leadWhere: Prisma.LeadWhereInput = {
    tenantId, campaign,
    ...("companies" in scope ? { companyId: { in: scope.companies } } : {}),
    ...("owner" in scope ? { assignedToId: scope.owner } : {}),
    ...("none" in scope ? { id: -1 } : {}),
  };
  const interactionWhere: Prisma.InteractionWhereInput = {
    tenantId, campaign, type: { not: "email" },
    ...("companies" in scope ? { companyId: { in: scope.companies } } : {}),
    ...("owner" in scope ? { userId: scope.owner } : {}),
    ...("none" in scope ? { id: -1 } : {}),
  };
  const [leads, interactions] = await Promise.all([
    db.lead.findMany({ where: leadWhere, select: { tier: true, outcome: true } }),
    db.interaction.findMany({ where: interactionWhere, select: { type: true, outcome: true } }).then((rows) => rows.map((r) => ({ type: r.type ?? "", outcome: r.outcome }))),
  ]);

  // targetsTotal is the denominator rendered right next to companiesContacted
  // (companiesContacted / targetsTotal), so it has to count the same kind of
  // thing companiesContacted does: companies that actually got a touch, in
  // this filtered view. It is NEVER the live audience count - countAudience
  // doesn't apply CALLABLE_STATUSES at all, so it would count KUKA / "Nem
  // érdekelt" companies the targets route will never draft, and an already-
  // contacted campaign with a small segment attached would render a lie like
  // 8/3 (Vanda, #118).
  const targetsTotal = companyIds.length;

  // audienceTotal is a SEPARATE, honest number: how big the campaign's live
  // target segment is right now, restricted to the same CALLABLE_STATUSES the
  // targets route enforces. Only meaningful unfiltered - a sender/wave filter
  // doesn't split a segment definition, so there's nothing to compute there.
  let audienceTotal: number | null = null;
  if (!scoped) {
    const reg = await campaignBySlug(tenantId, campaign);
    const resolution = await resolveAudience(tenantId, reg);
    if (resolution.kind === "ok") {
      audienceTotal = await countAudience({
        AND: [resolution.where, { pipelineStatus: { in: [...CALLABLE_STATUSES] } }],
      });
    }
  }

  return {
    campaign,
    waves,
    targetsTotal,
    audienceTotal,
    ...buildFunnel(drafts, leads, interactions),
  };
}

export interface CampaignStepTemplate {
  step: number;
  /** null when no content item sits in this campaign+step slot. */
  template: { itemId: number; title: string; status: string; live: boolean } | null;
  /** Unsent drafts of this step built from a template version older than the current live one. */
  staleCount: number;
}

/**
 * §6b: per-step template state for the campaign screen. ONE query for the
 * slots (templatesForCampaign) and one for the drafts — never one per step.
 * Rows cover 1..MAX_STEP plus any step actually used by a template or a draft.
 */
export async function getCampaignStepTemplates(campaign: string): Promise<CampaignStepTemplate[]> {
  const tenantId = await currentTenantId();
  const me = await requireUser();
  if ("ok" in me) return [];
  const parsed = z.string().trim().min(1).max(80).safeParse(campaign);
  if (!parsed.success) return [];
  const key = parsed.data;

  // Counted with a groupBy, not by pulling every draft row of the campaign:
  // the page is force-dynamic and a large campaign would ship thousands of
  // rows on every render just to count them (Vanda, #105).
  const [templates, groups] = await Promise.all([
    templatesForCampaign(tenantId, key),
    db.emailDraft.groupBy({
      by: ["step", "templateVersionId"],
      where: { tenantId, campaign: key, sentAt: null },
      _count: { _all: true },
    }),
  ]);

  const steps = new Set<number>(Array.from({ length: MAX_STEP }, (_, i) => i + 1));
  for (const s of templates.keys()) steps.add(s);
  for (const g of groups) steps.add(g.step);

  return [...steps].sort((a, b) => a - b).map((step) => {
    const t = templates.get(step) ?? null;
    const staleCount = groups
      .filter((g) => g.step === step
        && templateIsStale({ templateVersionId: g.templateVersionId, sentAt: null }, t))
      .reduce((n, g) => n + g._count._all, 0);
    return {
      step,
      template: t ? { itemId: t.itemId, title: t.title, status: t.status, live: t.liveVersionId !== null } : null,
      staleCount,
    };
  });
}
