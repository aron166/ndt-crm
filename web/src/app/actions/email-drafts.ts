"use server";

import { en } from "@/lib/en";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { setTenantSettings } from "@/lib/tenant-settings";
import { gateDraft, gateOn, templatesForCampaigns } from "@/lib/outreach/template";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { isAddressSuppressed, SUPPRESSED_ERROR } from "@/lib/suppression";
import { getActor, NOT_A_CRM_USER, requirePermission } from "@/lib/actor";
import { resolveDraftRecipient } from "@/lib/outreach/recipient";
import { deliverClaimedDraft, prepareDraftSend, settleStuckDraft } from "@/lib/outreach/send-draft";
import {
  type DraftStatus,
  isDraftStatus,
  isValidStep,
  canEdit,
  canApprove,
  canSend,
  CLAIMABLE_STATUSES,
} from "@/lib/outreach/drafts";
import { currentTenantId } from "@/lib/access/current";

const AUDIT_TYPE = "email_draft" as const;

// Every action checks the CRM user itself (2026-09-17): the proxy's login
// redirect proves a Supabase session, not a CRM user, and server actions are
// callable by id.
async function isCrmUser(): Promise<boolean> {
  const tenantId = await currentTenantId();
  return (await getActor(tenantId)).userId != null;
}
const DENIED = { ok: false as const, error: NOT_A_CRM_USER };

export interface DraftRow {
  id: number;
  companyId: number;
  companyName: string;
  personId: number | null;
  personName: string | null;
  campaign: string;
  step: number;
  subject: string;
  body: string;
  toEmail: string | null;
  status: DraftStatus;
  threadKey: string | null;
  providerMessageId: string | null;
  lastError: string | null;
  sentAt: string | null;
  /** When the row last changed; a `sending` row older than 10 minutes can be settled by hand. */
  updatedAt: string;
  createdAt: string;
  senderUserId: number | null;
  wave: number | null;
  dueAt: string | null;
  sentVia: string | null;
  externalThreadId: string | null;
  replyType: string | null;
  repliedAt: string | null;
  /** §6b: null when copy/send is allowed; else the reason the server will refuse it. */
  templateBlockedReason: string | null;
}

export interface DraftFilter {
  campaign?: string;
  step?: number;
  status?: string;
}

/** The list view never carries `body` (up to 20 000 chars/row) — fetch it
 * on demand per-row via `getDraftBody` when the editor expands. */
export type DraftListRow = Omit<DraftRow, "body">;

// A 2000-draft campaign must not push thousands of rows through a server
// action on every filter change — cap the list, newest first, and let the
// UI say so when it's truncated.
const MAX_LIST_ROWS = 200;

/** Drafts for the tenant, newest first (capped, body-free), plus the distinct campaign list for the filter bar. */
export async function listDrafts(
  filter?: DraftFilter,
): Promise<{ drafts: DraftListRow[]; campaigns: string[]; truncated: boolean }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return { drafts: [], campaigns: [], truncated: false };
  const where: Prisma.EmailDraftWhereInput = { tenantId };
  if (filter?.campaign) where.campaign = filter.campaign;
  if (filter?.step != null && isValidStep(filter.step)) where.step = filter.step;
  if (filter?.status && isDraftStatus(filter.status)) where.status = filter.status;

  const [rows, campaignRows] = await Promise.all([
    db.emailDraft.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: MAX_LIST_ROWS + 1, // +1 just to detect truncation, not to show it
      select: {
        id: true, companyId: true, personId: true, campaign: true, step: true,
        subject: true, toEmail: true, status: true, threadKey: true,
        providerMessageId: true, lastError: true, sentAt: true, createdAt: true, updatedAt: true,
        senderUserId: true, wave: true, dueAt: true, sentVia: true,
        externalThreadId: true, replyType: true, repliedAt: true,
        company: { select: { name: true } },
        person: { select: { firstName: true, lastName: true } },
      },
    }),
    db.emailDraft.findMany({
      where: { tenantId },
      select: { campaign: true },
      distinct: ["campaign"],
      orderBy: { campaign: "asc" },
    }),
  ]);

  const truncated = rows.length > MAX_LIST_ROWS;
  const page = truncated ? rows.slice(0, MAX_LIST_ROWS) : rows;

  // §6b: ONE query for every campaign on this page, never one per row and
  // never one per campaign.
  const templatesByCampaign = await templatesForCampaigns(
    tenantId,
    [...new Set(page.map((r) => r.campaign))],
  );

  return {
    drafts: page.map((r) => {
      const gate = gateOn(templatesByCampaign.get(r.campaign)?.get(r.step) ?? null);
      return {
        id: r.id,
        companyId: r.companyId,
        companyName: r.company.name,
        personId: r.personId,
        personName: r.person ? `${r.person.lastName} ${r.person.firstName}`.trim() : null,
        campaign: r.campaign,
        step: r.step,
        // Kept even when the step is blocked: the subject is how a human
        // identifies the row, and blanking it would leave a nameless card.
        // The BODY is what the server refuses (getDraftBody), and without a
        // body there is no email to send (Vanda, #105).
        subject: r.subject,
        toEmail: r.toEmail,
        status: r.status as DraftStatus,
        threadKey: r.threadKey,
        providerMessageId: r.providerMessageId,
        lastError: r.lastError,
        sentAt: r.sentAt?.toISOString() ?? null,
        updatedAt: r.updatedAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
        senderUserId: r.senderUserId,
        wave: r.wave,
        dueAt: r.dueAt?.toISOString() ?? null,
        sentVia: r.sentVia,
        externalThreadId: r.externalThreadId,
        replyType: r.replyType,
        repliedAt: r.repliedAt?.toISOString() ?? null,
        templateBlockedReason: gate.ok ? null : en(gate.error),
      };
    }),
    campaigns: campaignRows.map((c) => c.campaign),
    truncated,
  };
}

/** A single draft's body, fetched only when the editor expands a row — tenant-scoped. */
export async function getDraftBody(id: number): Promise<{ ok: true; body: string } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return DENIED;
  const row = await db.emailDraft.findFirst({
    where: { id, tenantId },
    select: { body: true, campaign: true, step: true, toEmail: true, personId: true, companyId: true },
  });
  if (!row) return { ok: false, error: "Draft not found" };
  if (await isAddressSuppressed(tenantId, await resolveDraftRecipient(tenantId, row))) return { ok: false, error: en(SUPPRESSED_ERROR) };
  // §6b: a draft whose step has an unapproved template may not be copied out
  // of the CRM. An empty slot passes - round one predates templates.
  const gate = await gateDraft(tenantId, row.campaign, row.step);
  if (!gate.ok) return { ok: false, error: en(gate.error) };
  return { ok: true, body: row.body };
}

export interface OutreachSettings {
  replyTo: string | null;
  footer: string | null;
}

/** tenants.settings.outreachReplyTo / outreachFooter. */
export async function getOutreachSettings(): Promise<OutreachSettings> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return { replyTo: null, footer: null };
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { settings: true } });
  const s = (tenant?.settings as Record<string, unknown> | null) ?? {};
  return {
    replyTo: typeof s.outreachReplyTo === "string" ? s.outreachReplyTo : null,
    footer: typeof s.outreachFooter === "string" ? s.outreachFooter : null,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The /outreach panel's two keys of tenants.settings, each by its own jsonb_set
 * (setTenantSettings), so a concurrent save from /leads/setup, /marketing or the
 * IMAP intake cannot be reverted by this one (inventory 4.F).
 */
export async function saveOutreachSettings(input: {
  replyTo: string;
  footer: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  const denied = await requirePermission(tenantId, "settings.manage");
  if (denied) return { ok: false, error: denied };
  const replyTo = input.replyTo.trim();
  if (replyTo && !EMAIL_RE.test(replyTo)) return { ok: false, error: "Invalid reply-to address" };
  const footer = input.footer.trim();

  const beforeSettings = await setTenantSettings(tenantId, {
    outreachReplyTo: replyTo || null,
    outreachFooter: footer || null,
  });
  await audit(
    "tenant",
    tenantId,
    "update",
    {
      outreachReplyTo: beforeSettings.outreachReplyTo ?? null,
      outreachFooter: beforeSettings.outreachFooter ?? null,
    },
    { outreachReplyTo: replyTo || null, outreachFooter: footer || null },
  );
  revalidatePath("/outreach");
  return { ok: true };
}

/** Edit a draft's subject/body — only while it's still editable. */
export async function updateDraft(
  id: number,
  input: { subject: string; body: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return DENIED;
  const row = await db.emailDraft.findFirst({ where: { id, tenantId } });
  if (!row) return { ok: false, error: "Draft not found" };
  if (!canEdit(row.status as DraftStatus)) {
    return { ok: false, error: "This draft can no longer be edited" };
  }
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject) return { ok: false, error: "Subject missing" };
  if (!body) return { ok: false, error: "Text missing" };

  await db.emailDraft.update({ where: { id }, data: { subject, body } });
  await audit(AUDIT_TYPE, id, "update", { subject: row.subject, body: row.body }, { subject, body });
  revalidatePath("/outreach");
  return { ok: true };
}

/** Approve a single draft. */
export async function approveDraft(id: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return DENIED;
  const row = await db.emailDraft.findFirst({ where: { id, tenantId } });
  if (!row) return { ok: false, error: "Draft not found" };
  if (!canApprove(row.status as DraftStatus)) {
    return { ok: false, error: "This draft cannot be approved in its current state" };
  }
  await db.emailDraft.update({ where: { id }, data: { status: "approved" } });
  await audit(AUDIT_TYPE, id, "update", { status: row.status }, { status: "approved" });
  revalidatePath("/outreach");
  return { ok: true };
}

/**
 * Approve every `draft`-status row in the given campaign (+ optional step).
 * `dryRun` counts the affected rows without approving anything — the UI uses
 * it to show "N piszkozat jóváhagyása?" before the user commits, since the
 * count can otherwise silently exceed what's visible on screen (the status
 * filter narrows the view, not this action's scope).
 */
export async function approveAll(
  campaign: string,
  step?: number,
  opts?: { dryRun?: boolean },
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return DENIED;
  const where: Prisma.EmailDraftWhereInput = {
    tenantId,
    campaign,
    status: "draft",
    ...(step != null && isValidStep(step) ? { step } : {}),
  };
  const rows = await db.emailDraft.findMany({ where, select: { id: true } });
  if (opts?.dryRun || rows.length === 0) return { ok: true, count: rows.length };

  await db.emailDraft.updateMany({ where, data: { status: "approved" } });
  for (const r of rows) {
    await audit(AUDIT_TYPE, r.id, "update", { status: "draft" }, { status: "approved" });
  }
  revalidatePath("/outreach");
  return { ok: true, count: rows.length };
}

/**
 * The only send path. One explicit human click per email — there is
 * deliberately no "send all".
 *
 * The row is CLAIMED before Resend is called: one conditional UPDATE moves it
 * out of every sendable status into `sending`, and only the caller that wins
 * that update proceeds. Reading the status and then sending — which is what
 * this did first — let a double-click, a second tab, or a retried server-action
 * POST put the same cold email in front of the same company twice. (Vanda, #88.)
 */
export async function sendDraft(id: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  if (!(await isCrmUser())) return DENIED;
  const row = await db.emailDraft.findFirst({ where: { id, tenantId } });
  if (!row) return { ok: false, error: "Draft not found" };
  if (!canSend(row.status as DraftStatus)) {
    return { ok: false, error: "This draft cannot be sent in its current state" };
  }
  const prep = await prepareDraftSend(tenantId, row);
  if (!prep.ok) return { ok: false, error: en(prep.error) };
  // Before the claim: a throw here must not leave the row stuck in `sending` (Vanda #200-7).
  const { userId } = await getActor(tenantId);

  // Claim it. Nothing below this line may run twice for one row.
  const claim = await db.emailDraft.updateMany({
    where: { id, tenantId, status: { in: CLAIMABLE_STATUSES } },
    data: { status: "sending" },
  });
  if (claim.count === 0) {
    revalidatePath("/outreach");
    return { ok: false, error: "This draft is being sent right now, or has already gone" };
  }
  const result = await deliverClaimedDraft(tenantId, row, prep, { userId });
  revalidatePath("/outreach");
  return result.ok ? result : { ...result, error: en(result.error) };
}

/**
 * A draft stuck in `sending` (the mailbox connection dropped after the data went over): an operator checks the
 * mailbox's Sent folder and settles it. "sent" records it as sent, "not_sent" returns it to approved. Admin or
 * manager only, tenant 1 (Vanda #218 r2).
 */
export async function settleStuckDraftAction(id: number, outcome: "sent" | "not_sent"): Promise<{ ok: true } | { ok: false; error: string }> {
  const tenantId = await currentTenantId();
  const { userId } = await getActor(tenantId);
  if (userId == null) return DENIED;
  if (!Number.isInteger(id) || id <= 0 || (outcome !== "sent" && outcome !== "not_sent")) return { ok: false, error: "Invalid data" };
  const denied = await requirePermission(tenantId, "campaigns.operate");
  if (denied) return { ok: false, error: denied };
  const r = await settleStuckDraft(tenantId, id, outcome, { userId });
  revalidatePath("/outreach");
  return r.ok ? r : { ...r, error: en(r.error) };
}
