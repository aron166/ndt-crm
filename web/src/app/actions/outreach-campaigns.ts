"use server";

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { templatesForCampaign, templateIsStale } from "@/lib/outreach/template";
import { getActor, NOT_A_CRM_USER } from "@/lib/actor";
import { MAX_STEP } from "@/lib/outreach/drafts";
import { buildFunnel, type CampaignFunnel } from "@/lib/outreach/campaign";
import { campaignBySlug, resolveAudience } from "@/lib/outreach/registry";
import { countAudience } from "@/lib/marketing/audience-query";
import { CALLABLE_STATUSES } from "@/lib/outreach/queue";
import { currentTenantId } from "@/lib/access/current";
import { worksInTenant } from "@/lib/access/membership";

// The numbers of a campaign's sending (the Sending view of /campaigns). Every action checks the CRM
// user itself: the proxy's login redirect is not an authorization check.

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
