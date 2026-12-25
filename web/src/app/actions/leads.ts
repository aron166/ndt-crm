"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { DEFAULT_LEAD_STATUSES, STAGE_DESCRIPTION_PLACEHOLDER, STAGE_DESCRIPTION_MAX } from "@/lib/leads/statuses";
import {
  changeLeadStatus, setLeadOutcome, assignLead, logLeadCallOutcome, setLeadQualification,
  lockLead,
} from "@/lib/leads/service";
import type { LeadOutcome } from "@/lib/leads/outcomes";
import { LOST_REASONS, LOST_NOTE_MAX, OFFER_TYPES, RECALL_REASONS } from "@/lib/leads/lifecycle";
import { atBudapest } from "@/lib/leads/lifecycle";
import { PAUSED } from "@/lib/leads/kinds";
import { pauseLead, resumeLead } from "@/lib/leads/pause";
import { userLeadCtx } from "@/lib/actor";
import { setTenantSettings } from "@/lib/tenant-settings";
import { parseQuestionList, parseQuestionSets } from "@/lib/leads/qualification";
import { parseScriptBlocks } from "@/lib/leads/scripts";
import { getLeadStatuses } from "@/lib/leads/queries";
import { deleteCompany } from "@/app/actions/companies";
import { deletePerson } from "@/app/actions/persons";
import { DEFAULT_DATA_COLOR } from "@/lib/data-colors";
import { leadIntakeSchema, MANUAL_LEAD_SOURCES } from "@/lib/leads/schema";
import { OPEN_WORK } from "@/lib/work/read";
import { asActor } from "@/lib/leads/actor-stamp";
import { ingestLead, NO_COMPANY } from "@/lib/leads/ingest";
import { startLeadLifecycle } from "@/lib/leads/lifecycle-sweep";
import { runAutomations } from "@/lib/automations/engine";
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";
import { syncLeadCallbackEvents } from "@/lib/integrations/google-calendar";
import { en, enError } from "@/lib/en";
import { currentTenantId } from "@/lib/access/current";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

export async function deleteLead(
  id: number,
  // Optional cascade: also soft-delete the linked company / person. Both are
  // recoverable (deletedAt + restore), so this stays non-destructive.
  cascade?: { company?: boolean; person?: boolean },
) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "records.delete");
  if ("error" in auth) return { error: auth.error };
  const lead = withMain(await db.lead.findFirst({
    where: { id, tenantId },
    select: {
      subject: true, serviceInterest: true, status: true,
      companyId: true, people: MAIN_PERSON, contact: { select: { personId: true } },
    },
  }));
  if (!lead) return { error: "Lead not found" };
  // Work and money hang on it.
  if (await db.work.findFirst({ where: { tenantId, leadId: id }, select: { id: true } })) return { error: "A job was made from this opportunity, so it cannot be deleted." };

  // Leads are thin process trackers — deleting one removes the tracker only;
  // the company, person/contact, interactions and any converted deal persist
  // unless the caller opts into the cascade below.
  await asActor(auth, (tx) => tx.lead.deleteMany({ where: { id, tenantId } }));
  await audit("lead", id, "delete",
    { subject: lead.subject, serviceInterest: lead.serviceInterest, status: lead.status }, null);

  if (cascade?.company && lead.companyId) await deleteCompany(lead.companyId);
  if (cascade?.person && lead.contact?.personId) await deletePerson(lead.contact.personId);

  revalidatePath("/leads");
  return { success: true };
}

/** Stage-move details from the board / lead page (W2). Plain JSON: dates are ISO strings. */
const moveDetailsSchema = z.object({
  event: z.string().trim().min(1).max(64).optional(),
  nextAction: z.string().trim().min(1).max(500).optional(),
  nextDue: z.coerce.date().optional(),
  offerType: z.enum(OFFER_TYPES).optional(),
  lostReason: z.enum(LOST_REASONS).optional(),
  lostNote: z.string().trim().max(LOST_NOTE_MAX).optional(),
  recallReason: z.enum(RECALL_REASONS).optional(),
  recallDate: z.coerce.date().optional(),
  /** Why it opens again. */
  note: z.string().trim().max(LOST_NOTE_MAX).optional(),
  /** "Demo held": the visit the button named. */
  visitTaskId: z.number().int().positive().optional(),
}).strict();
export type MoveLeadDetails = z.input<typeof moveDetailsSchema>;

export async function moveLead(leadId: number, newStatus: string, details: MoveLeadDetails = {}) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const parsed = moveDetailsSchema.safeParse(details);
  if (!parsed.success) return { error: en(parsed.error.issues[0]?.message ?? "Invalid data") };
  if (newStatus === PAUSED) return { error: "Pause it with a date and a reason" };
  const res = await changeLeadStatus(leadId, newStatus, ctx, parsed.data);
  if ("error" in res) return enError(res);
  await syncLeadCallbackEvents(tenantId, leadId);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  // Moving the card completes the lead's open callback task and creates the
  // stage's tasks, so the task surfaces are stale too.
  revalidatePath("/tasks");
  return { success: true as const };
}

const pauseSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a day ahead"),
  reason: z.enum(RECALL_REASONS, "Say why it waits"),
  note: z.string().trim().max(LOST_NOTE_MAX).optional(),
});

function paused(leadId: number) {
  for (const p of ["/", "/leads", `/leads/${leadId}`, "/tasks"]) revalidatePath(p);
}

/** "Pause until a date": back on the daily list that morning. */
export async function pauseLeadAction(leadId: number, input: { day: string; reason: string; note?: string }) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const parsed = pauseSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const [y, m, d] = parsed.data.day.split("-").map(Number);
  const res = await pauseLead(leadId, { until: atBudapest(y, m, d, 9), reason: parsed.data.reason, note: parsed.data.note }, ctx);
  if ("error" in res) return enError(res);
  await syncLeadCallbackEvents(tenantId, leadId);
  paused(leadId);
  return { success: true as const };
}

export async function resumeLeadAction(leadId: number) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await resumeLead(leadId, ctx);
  if ("error" in res) return enError(res);
  await syncLeadCallbackEvents(tenantId, leadId);
  paused(leadId);
  return { success: true as const };
}

/** open | lost. "Won" comes from an accepted offer only (actions/offers.ts). */
export async function setLeadOutcomeAction(leadId: number, outcome: LeadOutcome, lostReason?: string | null) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await setLeadOutcome(leadId, outcome, ctx, lostReason);
  if ("error" in res) return enError(res);
  await syncLeadCallbackEvents(tenantId, leadId);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  return { success: true as const };
}

export async function assignLeadAction(leadId: number, assignedToId: number | null) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await assignLead(leadId, assignedToId, ctx);
  if ("error" in res) return enError(res);
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  return { success: true };
}

/**
 * "Call result": the UI adapter over the shared logLeadCallOutcome. The
 * note-required / callback rules are validated in the service, not here.
 */
export async function logLeadCall(leadId: number, input: {
  outcome: string; note: string; callbackAt?: string | null; demoWith?: string | null;
  bookingAt?: string | null; bookingKind?: string | null;
  lostReason?: string | null; scriptVariant?: string | null; technologyWord?: string | null;
  callType?: string | null;
  /** Why it was lost, as a code; lostReason stays the words. */
  lostCode?: string | null;
  /** offer_accepted: the offer named on the button, null = it named none. */
  acceptQuoteId?: number | null;
  /** The meeting task the booking drawer created (call mode): log against it, no second task. */
  existingBookingTaskId?: number | null;
  /** One tap, sent again after a lost answer: the call is logged once, and the repeat is told it is saved. */
  tapId?: string;
}) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const callId = typeof input.tapId === "string" ? `tap~${leadId}~${input.tapId}` : null;
  const saved = async (): Promise<{ success: true; repeated: true; interactionId: number; bookingConflicts: []; warning?: string } | null> => {
    const call = callId && await db.interaction.findFirst({ where: { tenantId, leadId, callId }, select: { id: true } });
    return call ? { success: true, repeated: true, interactionId: call.id, bookingConflicts: [] } : null;
  };
  const before = await saved();
  if (before) return before;
  const res = await logLeadCallOutcome(
    leadId,
    {
      outcome: input.outcome,
      note: input.note,
      ...(input.callbackAt ? { callbackAt: input.callbackAt } : {}),
      ...(input.demoWith ? { demoWith: input.demoWith } : {}),
      ...(input.bookingAt ? { bookingAt: input.bookingAt } : {}),
      ...(input.bookingKind ? { bookingKind: input.bookingKind } : {}),
      ...(input.lostReason ? { lostReason: input.lostReason } : {}),
      ...(input.scriptVariant ? { scriptVariant: input.scriptVariant } : {}),
      ...(input.technologyWord ? { technologyWord: input.technologyWord } : {}),
      ...(input.callType ? { callType: input.callType } : {}),
      ...(input.lostCode ? { lostCode: input.lostCode } : {}),
      ...(input.acceptQuoteId !== undefined ? { acceptQuoteId: input.acceptQuoteId } : {}),
      ...(input.existingBookingTaskId ? { existingBookingTaskId: input.existingBookingTaskId } : {}),
      ...(callId ? { callId } : {}),
    },
    ctx,
  ).catch(async (err: unknown) => {
    // Both at the same moment: the other one wrote it, and this one wrote nothing.
    const other = (err as { code?: string } | null)?.code === "P2002" ? await saved() : null;
    if (other) return other;
    throw err;
  });
  if ("error" in res) return { error: en(res.error) };
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/tasks");
  return res;
}

/**
 * Edit a lead's own (process-tracker) fields. Company/person *content* lives on
 * their entity pages; here we only edit fields that belong to the lead itself,
 * plus company *reassignment* (fixing a mis-attached inbound lead). A lead must
 * always keep a company so it can still be converted, so clearing it is rejected.
 */
export async function updateLead(id: number, formData: FormData) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId);
  if ("error" in auth) return { error: auth.error };
  const before = await db.lead.findFirst({
    where: { id, tenantId },
    select: {
      subject: true, serviceInterest: true, source: true,
      estimatedValue: true, message: true, lostReason: true, companyId: true, outcome: true,
      campaign: true, people: { where: { isMain: true }, select: { personId: true } },
    },
  });
  if (!before) return { error: "Lead not found" };

  // Absent key → field not submitted, leave unchanged. Empty string → clear to null.
  const text = (k: string): string | null | undefined => {
    const v = formData.get(k);
    if (v === null) return undefined;
    const s = String(v).trim();
    return s === "" ? null : s;
  };

  const subject = text("subject");
  const serviceInterest = text("serviceInterest");
  const source = text("source");
  const message = text("message");
  const lostReason = text("lostReason");
  const campaign = text("campaign");
  if (campaign !== undefined && campaign !== null && campaign.length > 80) {
    return { error: "The campaign name can be at most 80 characters" };
  }
  // Editing must not be a back door around the mandatory-reason rule: a lost lead
  // keeps a reason (setLeadOutcome enforces it on the way in).
  if (before.outcome === "lost" && lostReason === null) {
    return { error: "A lost lead needs a reason" };
  }

  let estimatedValue: number | null | undefined = undefined;
  const valueRaw = formData.get("estimatedValue");
  if (valueRaw !== null) {
    const s = String(valueRaw).trim();
    if (s === "") estimatedValue = null;
    else {
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) return { error: "The estimated value is invalid" };
      estimatedValue = n;
    }
  }

  let companyId: number | null | undefined = undefined;
  const companyIdRaw = formData.get("companyId");
  if (companyIdRaw !== null) {
    const s = String(companyIdRaw).trim();
    if (s === "" && !before.people.length) return { error: "An opportunity needs a person or a company" };
    const parsed = s === "" ? null : parseInt(s, 10);
    if (parsed !== null && !Number.isInteger(parsed)) return { error: "Invalid company" };
    if (parsed !== null && parsed !== before.companyId) {
      const company = await db.company.findFirst({
        where: { id: parsed, tenantId }, select: { id: true },
      });
      if (!company) return { error: "Company not found" };
    }
    companyId = parsed;
  }

  await asActor(auth, async (tx) => {
    await lockLead(tx, tenantId, id);
    // The jobs still to be done or paid are for the corrected company too; a finished one stays as it was.
    if (companyId !== undefined && companyId !== before.companyId) await tx.work.updateMany({ where: { tenantId, leadId: id, ...OPEN_WORK }, data: { companyId } });
    await tx.lead.updateMany({
      where: { id, tenantId },
      data: {
        ...(subject !== undefined ? { subject } : {}),
        ...(serviceInterest !== undefined ? { serviceInterest } : {}),
        ...(source !== undefined ? { source } : {}),
        ...(message !== undefined ? { message } : {}),
        ...(lostReason !== undefined ? { lostReason } : {}),
        ...(estimatedValue !== undefined ? { estimatedValue } : {}),
        ...(companyId !== undefined ? { companyId, ...(companyId === null ? { contactId: null } : {}) } : {}),
        ...(campaign !== undefined ? { campaign } : {}),
      },
    });
  });

  const beforeValue = before.estimatedValue != null ? Number(before.estimatedValue) : null;
  audit("lead", id, "update",
    {
      subject: before.subject, serviceInterest: before.serviceInterest, source: before.source,
      estimatedValue: beforeValue, message: before.message, lostReason: before.lostReason,
      companyId: before.companyId, campaign: before.campaign,
    },
    {
      subject: subject !== undefined ? subject : before.subject,
      serviceInterest: serviceInterest !== undefined ? serviceInterest : before.serviceInterest,
      source: source !== undefined ? source : before.source,
      estimatedValue: estimatedValue !== undefined ? estimatedValue : beforeValue,
      message: message !== undefined ? message : before.message,
      lostReason: lostReason !== undefined ? lostReason : before.lostReason,
      companyId: companyId !== undefined ? companyId : before.companyId,
      campaign: campaign !== undefined ? campaign : before.campaign,
    },
  );

  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  return { success: true };
}

// ── Lead status (pipeline column) management ───────────────────────

function slugifyStatusKey(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "") // strip combining accents (á→a, ő→o)
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 50) || "status"
  );
}

export async function createLeadStatus(formData: FormData) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in auth) return { error: auth.error };
  const label = (formData.get("label") as string)?.trim();
  const color = (formData.get("color") as string) || DEFAULT_DATA_COLOR;
  if (!label) return { error: "Name is required" };

  // Generate a unique slug key for this tenant.
  const base = slugifyStatusKey(label);
  let key = base;
  let n = 1;
  while (await db.leadStatus.findFirst({ where: { tenantId, key } })) {
    key = `${base}_${++n}`;
  }

  const max = await db.leadStatus.aggregate({
    where: { tenantId },
    _max: { position: true },
  });

  await db.leadStatus.create({
    data: {
      tenantId, key, label, color,
      position: (max._max.position ?? -1) + 1,
      isInitial: false, isTerminal: false, isCommitment: false,
      description: STAGE_DESCRIPTION_PLACEHOLDER,
    },
  });
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

export async function upsertLeadStatus(formData: FormData) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in auth) return { error: auth.error };
  const id = parseInt(formData.get("id") as string);
  const label = (formData.get("label") as string)?.trim();
  const color = (formData.get("color") as string) || DEFAULT_DATA_COLOR;
  const isInitial = formData.get("isInitial") === "true";
  const isTerminal = formData.get("isTerminal") === "true";
  const isCommitment = formData.get("isCommitment") === "true";
  // Absent key → not submitted, leave unchanged. Empty string → clear to null.
  const descRaw = formData.get("description");
  const description = descRaw === null ? undefined : (String(descRaw).trim().slice(0, STAGE_DESCRIPTION_MAX) || null);
  if (!id) return { error: "Missing ID" };
  if (!label) return { error: "Name is required" };

  const existing = await db.leadStatus.findFirst({ where: { id, tenantId } });
  if (!existing) return { error: "Stage not found" };
  // Same guard as deleteLeadStatus: the tenant must never end up with zero initial
  // statuses. Without this, un-checking the flag here silently leaves the board with
  // no entry column, so leads with a null/deleted status stop rendering anywhere.
  if (existing.isInitial && !isInitial) {
    return { error: "The first stage flag cannot be removed: mark another one first." };
  }

  // Exactly one initial status and one commitment status (the megrendelés
  // column): clear the flag on the others when setting it here. A status can't
  // be both initial and terminal; the commitment point is mid-pipeline so it's
  // never terminal/initial.
  await db.$transaction([
    ...(isInitial
      ? [db.leadStatus.updateMany({ where: { tenantId, isInitial: true, NOT: { id } }, data: { isInitial: false } })]
      : []),
    ...(isCommitment
      ? [db.leadStatus.updateMany({ where: { tenantId, isCommitment: true, NOT: { id } }, data: { isCommitment: false } })]
      : []),
    db.leadStatus.update({
      where: { id },
      data: {
        label,
        color,
        isInitial,
        isTerminal: isInitial || isCommitment ? false : isTerminal,
        isCommitment: isInitial ? false : isCommitment,
        ...(description !== undefined ? { description } : {}),
      },
    }),
  ]);
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

export async function deleteLeadStatus(id: number) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in auth) return { error: auth.error };
  const status = await db.leadStatus.findFirst({ where: { id, tenantId } });
  if (!status) return { error: "Stage not found" };
  if (status.isInitial) return { error: "The first stage cannot be deleted: mark another one first." };

  const remaining = await db.leadStatus.count({ where: { tenantId } });
  if (remaining <= 1) return { error: "At least one stage must remain." };

  // Reassign any leads in this column to the initial status so none are orphaned.
  const initial = await db.leadStatus.findFirst({ where: { tenantId, isInitial: true } });
  const fallbackKey = initial?.key ?? "new";
  await asActor(auth, (tx) => tx.lead.updateMany({
    where: { tenantId, status: status.key },
    data: { status: fallbackKey },
  }));
  await db.leadStatus.delete({ where: { id } });
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

export async function seedDefaultLeadStatuses() {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in auth) return { error: auth.error };
  const count = await db.leadStatus.count({ where: { tenantId } });
  if (count > 0) return { error: "Stages already exist" };
  await db.leadStatus.createMany({
    data: DEFAULT_LEAD_STATUSES.map((s) => ({ tenantId, ...s })),
  });
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

export async function reorderLeadStatuses(orderedIds: number[]) {
  const tenantId = await currentTenantId();
  const auth = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in auth) return { error: auth.error };
  // All ids must belong to this tenant (app-level scoping is the only guard).
  const owned = await db.leadStatus.count({
    where: { tenantId, id: { in: orderedIds } },
  });
  if (owned !== orderedIds.length) return { error: "Invalid order" };

  await db.$transaction(
    orderedIds.map((id, index) =>
      db.leadStatus.updateMany({
        where: { id, tenantId },
        data: { position: index },
      }),
    ),
  );
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

// ── Setter tab: qualification answers + the tenant's question list ──

/** Setter answers — the logic lives in the shared lib/leads/service.ts. */
export async function saveLeadQualification(leadId: number, answers: Record<string, string>) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return ctx;
  const res = await setLeadQualification(leadId, answers, ctx);
  if ("error" in res) return enError(res);
  revalidatePath(`/leads/${leadId}`);
  return { success: true };
}

/**
 * Replace the tenant's question model — the named sets, the questions, and the
 * intro-material link. All three live in tenants.settings, so they save
 * together in one write.
 *
 * Re-wording, reordering, adding and removing questions all come through here
 * and NONE of them touches a stored answer: answers are keyed by `slug`, the
 * editor round-trips the slug it was given, and a removed question's answers
 * stay on the lead (they simply stop being rendered).
 */
export async function saveQualificationQuestions(
  questions: unknown,
  sets: unknown,
  introUrl?: string,
) {
  const tenantId = await currentTenantId();
  // Server actions are callable by id — the (app) layout's session redirect
  // gates RENDERING, not this POST. Tenant config needs the same gate as every
  // other lead mutation.
  const ctx = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in ctx) return ctx;

  const parsed = parseQuestionList(questions);
  if ("error" in parsed) return enError(parsed);
  const parsedSets = parseQuestionSets(sets);
  if ("error" in parsedSets) return enError(parsedSets);

  // A question pointing at a set that does not exist would never be asked
  // anywhere and would be invisible in the editor.
  const setKeys = new Set(parsedSets.map((s) => s.key));
  for (const q of parsed) {
    for (const key of q.sets ?? []) {
      if (!setKeys.has(key)) return { error: `Unknown question set: ${key}` };
    }
  }

  const url = (introUrl ?? "").trim();
  // https-only, same rule as webhook_out: this link goes out in customer email.
  if (url && !/^https:\/\//i.test(url)) return { error: "The product brochure link must start with https://" };
  if (url.length > 500) return { error: "The link is too long" };

  const next = {
    qualificationQuestions: parsed,
    qualificationSets: parsedSets,
    introMaterialUrl: url || null,
  };
  const before = await setTenantSettings(tenantId, next);
  await audit("tenant", tenantId, "update", before, next);

  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

/** Replace the tenant's call-script A/B variants (block format, see scripts.ts). */
export async function saveScriptVariants(text: string) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId, "settings.manage");
  if ("error" in ctx) return ctx;

  const parsed = parseScriptBlocks(text);
  if ("error" in parsed) return enError(parsed);

  const before = await setTenantSettings(tenantId, { scriptVariants: parsed });
  await audit("tenant", tenantId, "update", before, { scriptVariants: parsed });

  // The variants ride as a prop on every call surface — a deleted one must stop
  // being offered, or the next call fails validation AFTER it was made.
  revalidatePath("/leads/setup");
  revalidatePath("/leads");
  return { success: true };
}

// ── Task → kanban: ticking a call task must never advance the stage silently ──

/**
 * What the "which stage should it move to?" prompt needs, fetched lazily when the
 * modal opens (not on every task render). Returns null when the task serves no
 * lead, and the caller then shows no prompt at all.
 *
 * Any lead-linked task asks, not only call tasks (BACKLOG item 6 / raw42 #3).
 * The demo booking `logLeadCallOutcome` creates is a `meeting` task, and the
 * demo happening is exactly when the card should move; while this was gated on
 * `type === "call"` ticking that task off asked nothing at all.
 */
export async function getLeadStagePrompt(taskId: number) {
  const tenantId = await currentTenantId();
  // Server actions are publicly callable by id — this one reads lead/contact
  // metadata, so it needs the same auth gate as every other lead action.
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return null;

  const task = await db.task.findFirst({
    where: { id: taskId, tenantId },
    select: { leadId: true },
  });
  if (!task?.leadId) return null;

  const lead = withMain(await db.lead.findFirst({
    where: { id: task.leadId, tenantId },
    select: {
      id: true, status: true, outcome: true, convertedDealId: true,
      company: { select: { name: true } },
      people: MAIN_PERSON, contact: { select: { person: { select: { firstName: true, lastName: true } } } },
    },
  }));
  if (!lead) return null;
  // A closed lead has left the board; there is no stage to pick.
  if (lead.outcome !== "open" || lead.convertedDealId) return null;

  const p = lead.contact?.person;
  const who = p ? `${p.lastName ?? ""} ${p.firstName ?? ""}`.trim() : null;
  const statuses = await getLeadStatuses(tenantId);
  return {
    leadId: lead.id,
    currentStatus: lead.status,
    title: [who, lead.company?.name].filter(Boolean).join(" · ") || `Lead #${lead.id}`,
    // A pause is not a stage: it asks for a date and a reason, on the page of the opportunity.
    statuses: statuses.filter((st) => st.key !== PAUSED || lead.status === PAUSED).map((st) => ({ key: st.key, label: st.label, description: st.description })),
  };
}

// ── Manual entry: a user records a lead by hand (e.g. a phone call) ──

const blankToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optText = (max: number) => z.preprocess(blankToUndef, z.string().trim().max(max).optional());
const manualLeadSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(300),
  phone: optText(100),
  email: z.preprocess(blankToUndef, z.string().trim().email("Invalid email address.").max(300).optional()),
  company: optText(300),
  source: z.preprocess(blankToUndef, z.enum(MANUAL_LEAD_SOURCES).default("telefon")),
  note: optText(2000),
}).refine((d) => d.phone || d.email, { message: "A phone number or email address is required." });
export type ManualLeadInput = z.input<typeof manualLeadSchema>;

/**
 * Same ingest as POST /api/leads (dedupe, company/person/contact linking, initial status,
 * audit, app event), channel "manual". Internal effects only: the SLA lifecycle and the
 * lead_created automations minus send_email/webhook_out. No auto reply, intro, form alert or
 * ping: the user entering the lead is the one they would tell.
 */
export async function createLead(input: ManualLeadInput) {
  const tenantId = await currentTenantId();
  const ctx = await userLeadCtx(tenantId);
  if ("error" in ctx) return { error: ctx.error };
  const parsed = manualLeadSchema.safeParse(input);
  if (!parsed.success) return { error: en(parsed.error.issues[0]?.message ?? "Invalid data") };
  const { name, phone, email, company, source, note } = parsed.data;

  // No company typed: a private person, and the opportunity is theirs (ingest.ts makes no company of this name).
  const intake = leadIntakeSchema.safeParse({
    company_name: company || `${NO_COMPANY} ${name.slice(0, 200)} (${email || phone})`,
    contact_name: name, contact_email: email, contact_phone: phone,
    message: note, source, channel: "manual",
  });
  if (!intake.success) return { error: en(intake.error.issues[0]?.message ?? "Invalid data") };

  // Ingest makes a new lead even for a known person (it reuses the person by email), so say so.
  // Phones compare on the last 9 digits: "+36 30 123 4567", "06 30 123 4567" and "+36301234567" are one number.
  const phoneTail = phone ? phone.replace(/\D/g, "").slice(-9) : "";
  const byEmail = email
    ? await db.lead.findFirst({
        where: { tenantId, OR: [{ contact: { email: { equals: email, mode: "insensitive" } } }, { people: { some: { isMain: true, person: { email: { equals: email, mode: "insensitive" } } } } }] },
        orderBy: { createdAt: "desc" }, select: { id: true },
      })
    : null;
  const byPhone = !byEmail && phoneTail.length >= 6
    ? (await db.$queryRaw<{ id: number }[]>`
        SELECT l."id" FROM "leads" l
          LEFT JOIN "contacts" c ON c."id" = l."contact_id" AND c."tenant_id" = l."tenant_id"
          LEFT JOIN "opportunity_people" op ON op."lead_id" = l."id" AND op."tenant_id" = l."tenant_id" AND op."is_main"
          LEFT JOIN "persons" p ON p."id" = op."person_id" AND p."tenant_id" = l."tenant_id"
         WHERE l."tenant_id" = ${tenantId}
           AND ${phoneTail} IN (right(regexp_replace(c."phone", '\\D', '', 'g'), 9), right(regexp_replace(p."phone", '\\D', '', 'g'), 9))
         ORDER BY l."created_at" DESC LIMIT 1`)[0] ?? null
    : null;
  const existing = byEmail ?? byPhone;

  const result = await db.$transaction((tx) => ingestLead(intake.data, { tenantId, appSlug: "ndt-crm", userId: ctx.userId }, tx));
  // The user who took the call owns the lead, so the first-call task is theirs, not the default host's.
  await asActor(ctx, (tx) => tx.lead.updateMany({ where: { id: result.leadId, tenantId }, data: { assignedToId: ctx.userId } }));
  await audit("lead", result.leadId, "update", { assignedToId: null },
    { assignedToId: ctx.userId, enteredByUserId: ctx.userId, channel: "manual", source });
  await startLeadLifecycle(tenantId, result.leadId);
  await runAutomations({
    type: "lead_created", tenantId, leadId: result.leadId, companyId: result.companyId,
    personId: result.personId, companyName: intake.data.company_name,
    skipActionTypes: OUTBOUND_ACTION_TYPES,
    fields: {
      company: intake.data.company_name, source, channel: "manual", campaign: null,
      serviceInterest: null, message: note ?? null, sourceApp: "ndt-crm", tier: result.tier,
    },
  });
  revalidatePath("/leads");
  revalidatePath("/tasks");
  return { success: true as const, leadId: result.leadId, duplicateOf: existing?.id ?? null, personReused: result.personReused };
}
