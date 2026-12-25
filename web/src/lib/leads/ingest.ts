import type { Prisma } from "@prisma/client";
import type { LeadIntake } from "./schema";
import { stopTouchesAfterReply } from "@/lib/outreach/stop-touches";
import { normalizeIntakeAnswers, withAnswers, effectiveAnswers } from "./qualification";
import { computeTier, type LeadTier } from "./tier";
import { w2FieldsFromAnswers } from "./lifecycle";
import { openLead } from "./open-lead";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

// Transaction-agnostic lead ingestion (Platform Foundation #4).
//
// All writes go through the `tx` client passed in, so the caller controls the
// transaction boundary and this function stays unit-testable with a mock.
// Honours the non-negotiables: tenant scoping on every query, Person is the
// permanent entity (deduped by email), Contact is the time-bounded link,
// audit_log + app_events are append-only.

// The narrow slice of the Prisma client this needs. The real Prisma
// TransactionClient satisfies it structurally; tests pass a mock.
export interface LeadTx {
  $executeRaw: Prisma.TransactionClient["$executeRaw"];
  company: {
    findFirst(args: Prisma.CompanyFindFirstArgs): Promise<{ id: number } | null>;
    create(args: Prisma.CompanyCreateArgs): Promise<{ id: number }>;
  };
  person: {
    findFirst(args: Prisma.PersonFindFirstArgs): Promise<{ id: number } | null>;
    create(args: Prisma.PersonCreateArgs): Promise<{ id: number }>;
  };
  contact: {
    findFirst(args: Prisma.ContactFindFirstArgs): Promise<{ id: number } | null>;
    create(args: Prisma.ContactCreateArgs): Promise<{ id: number }>;
  };
  lead: {
    create(args: Prisma.LeadCreateArgs): Promise<{ id: number }>;
    findFirst(args: Prisma.LeadFindFirstArgs): Promise<{ id: number; companyId: number | null; contactId: number | null; createdAt?: Date; customFields?: unknown; contact?: { personId: number } | null } | null>;
  };
  campaign: {
    findFirst(args: Prisma.CampaignFindFirstArgs): Promise<{ slug: string } | null>;
  };
  emailDraft: {
    findFirst(args: Prisma.EmailDraftFindFirstArgs): Promise<{ id: number; companyId: number; campaign: string } | null>;
    updateMany(args: Prisma.EmailDraftUpdateManyArgs): Promise<{ count: number }>;
  };
  leadStatus: {
    findFirst(args: Prisma.LeadStatusFindFirstArgs): Promise<{ key: string } | null>;
  };
  auditLog: {
    create(args: Prisma.AuditLogCreateArgs): Promise<{ id: number }>;
  };
  opportunityPerson: {
    create(args: Prisma.OpportunityPersonCreateArgs): Promise<unknown>;
  };
  appEvent: {
    create(args: Prisma.AppEventCreateArgs): Promise<{ id: number }>;
  };
}

export interface IngestCtx {
  tenantId: number;
  /** App slug from the authenticated key — the canonical source app. */
  appSlug: string;
  /**
   * The exact draft a human marked as answered in /outreach. Without it the
   * reply is attributed to the newest sent touch under `draft_key` — right for
   * the intake skill, wrong when a person clicked a specific row. Still has to
   * match `draft_key`, so it cannot point outside the vouched outreach.
   */
  draftId?: number;
  /** The signed-in person, when somebody typed the lead in. */
  userId?: number | null;
}

export interface IngestResult {
  leadId: number;
  /** Always set. See `deduped`. */
  /**
   * True when `thread_key` matched a lead that already existed, so nothing was
   * created and `leadId` is the original. The reply-intake skill runs on a
   * schedule and re-reads the same Gmail thread; this is the signal that it
   * correctly did nothing the second time.
   */
  deduped: boolean;
  /** The draft this reply answered, when `thread_key` matched one. */
  draftId: number | null;
  /** Set on a deduped repeat that matched by idempotency_key: lets the route recover effects a failed first request never ran. */
  viaIdempotencyKey?: true;
  leadCreatedAt?: Date;
  /** The route stamps customFields.effects_done_at once the post-commit effects ran. */
  effectsDone?: boolean;
  /** Derived qualification tier, null when no answers were submitted. */
  tier: LeadTier | null;
  companyId: number | null;
  personId: number | null;
  /** True when an existing company was reused (deduped). */
  companyReused: boolean;
  /** True when an existing person was reused (deduped by email). */
  personReused: boolean;
  /** What the new lead was filed under. */
  campaign?: string | null;
}

/** An ad tag comes from a URL, so anybody can write it: it counts only when it is one of our campaigns. */
async function ourCampaign(tx: LeadTx, tenantId: number, tags: (string | null | undefined)[]): Promise<string | null> {
  for (const slug of tags) if (slug && (await tx.campaign.findFirst({ where: { tenantId, slug }, select: { slug: true } }))) return slug;
  return null;
}

function splitName(name: string | undefined, emailFallback?: string): {
  firstName: string;
  lastName: string;
} {
  const trimmed = (name ?? "").trim();
  if (trimmed) {
    const parts = trimmed.split(/\s+/);
    if (parts.length === 1) return { firstName: parts[0], lastName: "-" };
    // Hungarian convention elsewhere stores lastName first, but inbound web
    // forms are "First Last". Keep it simple and reversible: first token =
    // first name, remainder = last name.
    return { firstName: parts[0], lastName: parts.slice(1).join(" ") };
  }
  const local = emailFallback?.split("@")[0];
  return { firstName: local || "Lead", lastName: "-" };
}

/** Reserved prefix for app-namespaced thread keys; callers may not send it (schema). */
export const APP_THREAD_KEY_PREFIX = "app~";

/** The stored form of a thread key that no draft vouched for: `app~<appSlug>~<key>`, lowercased. */
export function appThreadKey(appSlug: string, threadKey: string): string {
  return `${APP_THREAD_KEY_PREFIX}${appSlug.trim().toLowerCase()}~${threadKey.trim().toLowerCase()}`;
}

/** What the landing page and our own form write when nobody named a company: a private person, not a company of that name. */
export const NO_COMPANY = "(érdeklődő)";
const isNoCompany = (name: string) => /^\((magán)?érdeklődő\)/i.test(name.trim());

/** Dedupe Person by email within the tenant (Person is the permanent entity). */
async function resolvePerson(
  input: Pick<LeadIntake, "contact_name" | "contact_email" | "contact_phone">, tenantId: number, tx: Pick<LeadTx, "person">,
): Promise<{ personId: number; personReused: boolean }> {
  let person: { id: number } | null = null;
  if (input.contact_email) {
    person = await tx.person.findFirst({
      where: { tenantId, email: { equals: input.contact_email, mode: "insensitive" } },
      select: { id: true },
    });
  }
  const personReused = Boolean(person);
  if (!person) {
    const { firstName, lastName } = splitName(input.contact_name, input.contact_email);
    person = await tx.person.create({
      data: {
        tenantId,
        firstName,
        lastName,
        email: input.contact_email ?? null,
        phone: input.contact_phone ?? null,
      },
      select: { id: true },
    });
  }
  return { personId: person.id, personReused };
}

/** Who wrote to us: the company, the person and their link, found or created. Used with a lead, and alone for a cold "no", which is saved but is no lead. */
export async function resolveParty(
  input: Pick<LeadIntake, "company_name" | "contact_name" | "contact_email" | "contact_phone">,
  tenantId: number,
  tx: Pick<LeadTx, "company" | "person" | "contact">,
  knownCompanyId?: number,
): Promise<{ companyId: number; personId: number; contactId: number; companyReused: boolean; personReused: boolean }> {
  // 1. Dedupe Company by exact name (case-insensitive) within the tenant —
  // unless the thread key already told us the company for certain.
  const existingCompany = knownCompanyId != null
    ? { id: knownCompanyId }
    : await tx.company.findFirst({
        where: { tenantId, name: { equals: input.company_name, mode: "insensitive" } },
        select: { id: true },
      });
  const companyReused = Boolean(existingCompany);
  const company =
    existingCompany ??
    (await tx.company.create({
      data: {
        tenantId,
        name: input.company_name,
        accountType: "Lead",
      },
      select: { id: true },
    }));

  const { personId, personReused } = await resolvePerson(input, tenantId, tx);

  // 3. Ensure a current Contact linking person ↔ company (time-bounded state).
  let contact = await tx.contact.findFirst({
    where: { tenantId, personId, companyId: company.id, endedAt: null },
    select: { id: true },
  });
  if (!contact) {
    contact = await tx.contact.create({
      data: {
        tenantId,
        personId,
        companyId: company.id,
        email: input.contact_email ?? null,
        phone: input.contact_phone ?? null,
        startedAt: new Date(),
      },
      select: { id: true },
    });
  }
  return { companyId: company.id, personId, contactId: contact.id, companyReused, personReused };
}

export async function ingestLead(
  input: LeadIntake,
  ctx: IngestCtx,
  tx: LeadTx,
): Promise<IngestResult> {
  const { tenantId } = ctx;
  // sourceApp is authoritative from the authenticated key — the payload's
  // source_app is deliberately ignored, so a key issued to app X can never
  // attribute a lead to app Y. (input.source_app is still preserved verbatim
  // inside the app_events payload below for raw-submission traceability.)
  const sourceApp = ctx.appSlug.trim();

  // 0. Reply intake (addendum item 3). A `thread_key` means "this is an answer
  // to a cold email we sent", and it does two things no other intake does:
  //
  //   (a) IDEMPOTENCY. The reply-intake skill is schedulable and will see the
  //       same Gmail thread on its next run. If a lead already carries this
  //       thread key we return it untouched — no second lead, no second
  //       company, no second automation firing. (The unique index on
  //       (tenant_id, thread_key) is the real guarantee; this is the fast path.)
  //   (b) COMPANY IDENTITY. We already know exactly who we mailed, so the lead
  //       is attached to the DRAFT's company rather than dedupe-by-name on
  //       whatever the replier typed in their signature. Name dedupe is the
  //       weakest link in this intake (STATUS.md: every "(magánérdeklődő)"
  //       collapses onto one row); a thread key sidesteps it entirely.
  // `thread_key` is caller-supplied on a CORS-open, app-key endpoint, and real
  // draft keys are `campaign-slug:companyId` — enumerable. Left untrusted, any
  // key in the tenant could claim a thread: the forged lead owns it, so the
  // genuine reply later comes back `deduped: true`, writes nothing, and alerts
  // nobody. So a thread key is honoured ONLY on the cold-email channel and ONLY
  // when `draft_key` resolves to a real draft of ours — the draft is what
  // vouches for the claim. Anything else falls through to the ordinary intake
  // path with no key stored. (Vanda, #89.)
  const claimedThreadKey = input.thread_key?.trim() || null;
  const draftKey = input.draft_key?.trim() || null;
  const isColdEmailReply = input.channel === "cold_email";
  // The draft is found by the DRAFT key, never by the conversation key, and FIRST:
  // which key form to match depends on it. Newest sent touch first: once touches 1
  // and 2 are both out they share one draft key, and an unordered findFirst reported
  // whichever row Postgres happened to return as "the draft this reply answered". (Vanda, #89.)
  const draft = draftKey && isColdEmailReply
    ? await tx.emailDraft.findFirst({
        where: { tenantId, threadKey: draftKey, ...(ctx.draftId != null ? { id: ctx.draftId } : {}) },
        orderBy: [{ sentAt: "desc" }, { step: "desc" }],
        select: { id: true, companyId: true, campaign: true },
      })
    : null;

  // Without a draft of ours to vouch for it, a thread key is still honoured, but
  // NAMESPACED by the authenticated app under a reserved prefix no caller can send
  // (the schema rejects "app~"): the app key is the voucher, so an app dedupes only
  // its own threads and never claims another app's or a draft-vouched key. Exactly
  // one form is matched, so an unvouched caller cannot land on a vouched lead either
  // (growth cold-email tool, 2026-11-10; Vanda #166-1, #166-2).
  // A client's idempotency_key (the landing) dedupes through the same column and unique index,
  // namespaced by app under the reserved prefix with an "idem~" marker, so it never meets a
  // draft-vouched key. A cold-email reply keeps its thread key. shortcut: "idem~" is not
  // reserved, so one app's thread_key "idem~x" and idempotency_key "x" would share a row; same app
  // only, harmless, and a reserved marker would need a thread_key schema rule.
  const idemKey = input.idempotency_key?.trim() || null;
  const matchKey = isColdEmailReply && claimedThreadKey
    ? (draft ? claimedThreadKey : appThreadKey(sourceApp, claimedThreadKey))
    : idemKey ? appThreadKey(sourceApp, `idem~${idemKey}`) : null;

  if (matchKey) {
    const existingLead = withMain(await tx.lead.findFirst({
      where: { tenantId, threadKey: matchKey },
      select: { id: true, companyId: true, createdAt: true, customFields: true, people: MAIN_PERSON, contact: { select: { personId: true } } },
    }));
    if (existingLead) {
      const viaIdem = !(isColdEmailReply && claimedThreadKey) && idemKey != null;
      return {
        leadId: existingLead.id,
        deduped: true,
        draftId: null,
        tier: null,
        companyId: existingLead.companyId,
        personId: existingLead.contact?.personId ?? null,
        companyReused: true,
        personReused: true,
        ...(viaIdem ? {
          viaIdempotencyKey: true as const,
          leadCreatedAt: existingLead.createdAt,
          effectsDone: Boolean((existingLead.customFields as Record<string, unknown> | null)?.effects_done_at),
        } : {}),
      };
    }
  }

  // A draft-vouched key is stored as is; otherwise the app-namespaced key.
  const threadKey = matchKey;

  // A private person gets no made-up company: the opportunity is theirs. A cold mail went to a company, so its reply always has one.
  const privatePerson = draft == null && !isColdEmailReply && isNoCompany(input.company_name);
  const { companyId, personId, contactId, companyReused, personReused } = privatePerson
    ? { companyId: null, contactId: null, companyReused: false, ...(await resolvePerson(input, tenantId, tx)) }
    : await resolveParty(input, tenantId, tx, draft?.companyId);

  // 4. Create the Lead at the tenant's INITIAL status (the configurable entry
  //    column of the lead pipeline; falls back to "new"). Marketing passthrough
  //    + contact snapshot live on custom_fields, mirroring the deals pattern.
  const initialStatus = await tx.leadStatus.findFirst({
    where: { tenantId, isInitial: true },
    orderBy: { position: "asc" },
  });
  const statusKey = initialStatus?.key ?? "new";

  const customFields: Record<string, unknown> = {};
  const passthrough: (keyof LeadIntake)[] = [
    "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
    "referrer", "landing_variant", "external_id", "lead_score", "priority",
    "gclid", "fbclid", "entry_path", "submit_path", "landing_route",
    "last_touch_utm_source", "last_touch_utm_medium", "last_touch_utm_campaign", "last_touch_utm_content",
    "last_touch_utm_term", "last_touch_referrer",
  ];
  for (const k of passthrough) {
    if (input[k] !== undefined && input[k] !== null) customFields[k] = input[k];
  }
  // Preserve the raw submitted contact details even after they're normalised
  // onto Person/Contact.
  if (input.contact_name) customFields.contact_name = input.contact_name;
  if (input.contact_email) customFields.contact_email = input.contact_email;
  if (input.contact_phone) customFields.contact_phone = input.contact_phone;
  // Qualification answers (locked model) + the tier they derive. `tier` is a
  // real column so the board can filter and count on it; the answers stay JSON.
  const answers = normalizeIntakeAnswers(input.qualification);
  const hasAnswers = Object.keys(answers).length > 0;
  // Provenance: everything arriving here came off a FORM, so it is recorded as
  // such with the set and campaign it came on. A setter's later answer to the
  // same slug outranks this one without erasing it (see setLeadQualification).
  const answerSources = hasAnswers
    ? withAnswers({}, "form", answers, {
        set: input.question_set ?? undefined,
        campaign: input.campaign ?? draft?.campaign ?? undefined,
      })
    : {};
  // A derived tier wins whenever the answers actually place the lead; the
  // caller's pre-tier (cold-outreach leads, tiered by research before any
  // answers exist) is the fallback. A setter filling answers later takes over,
  // but answers that derive to null — "not placeable yet" — do not erase what
  // the research already knew.
  const tier = (hasAnswers ? computeTier(answers) : null) ?? input.tier ?? null;

  const campaign = input.campaign ?? draft?.campaign ?? (await ourCampaign(tx, tenantId, [input.last_touch_utm_campaign, input.utm_campaign]));
  const lead = await openLead(tx, {
    tenantId,
    companyId,
    contactId,
    source: input.source,
    sourceApp,
    channel: input.channel,
    // A reply to our outreach belongs to that outreach's campaign even when
    // the intake skill forgot to say so — the dashboard counts leads by it.
    campaign,
    threadKey,
    status: statusKey,
    subject: input.service_interest ?? null,
    message: input.message ?? null,
    serviceInterest: input.service_interest ?? null,
    receivedDate: new Date(),
    ...(hasAnswers
      ? {
          qualification: effectiveAnswers(answerSources) as Prisma.InputJsonValue,
          answerSources: answerSources as Prisma.InputJsonValue,
        }
      : {}),
    ...(tier ? { tier } : {}),
    // W2 columns from the form answers (intent, buyer_type); unknown slugs stay null.
    ...(privatePerson ? { buyerType: "private" } : {}),
    ...w2FieldsFromAnswers(answers),
    ...(Object.keys(customFields).length > 0
      ? { customFields: customFields as Prisma.InputJsonValue }
      : {}),
  }, { userId: ctx.userId ?? null, agentId: ctx.userId == null ? sourceApp : null }, privatePerson ? { privatePersonId: personId } : {});
  if (privatePerson) await tx.opportunityPerson.create({ data: { tenantId, leadId: lead.id, personId, roles: ["asked"], isMain: true } });

  // 5. Audit (append-only). Attributed to the source app, no user.
  await tx.auditLog.create({
    data: {
      tenantId,
      actorUserId: null,
      action: "create",
      entityType: "lead",
      entityId: lead.id,
      changes: {
        before: null,
        after: {
          companyId,
          personId,
          contactId,
          source: input.source,
          sourceApp,
          channel: input.channel,
          status: statusKey,
        },
      } as Prisma.InputJsonValue,
    },
  });

  // 5b. The answered draft is now `replied`. Scoped to the tenant AND to the
  // statuses a reply can legitimately arrive on — only a draft we actually SENT
  // can be replied to, so a never-sent row cannot be flipped by a forged
  // thread key, and an already-`replied` row is not rewritten on a later reply
  // in the same thread.
  // Scoped to the ONE draft row we resolved, by id — not to every draft sharing
  // this key. `threadKeyFor()` slugifies the campaign name, so "Q1 2026" and
  // "Q1-2026" produce the same key for one company; an updateMany on the key
  // would mark both campaigns' emails replied off a single answer.
  // (Vanda, #89.)
  if (draft) {
    // A reply must STOP the sequence: touches 2-4 sit at draft/approved with no thread key and
    // would survive the flip (Vanda, #89). The shared rule also stops the company's other
    // campaigns (C2, 2026-11-12). Only a SENT draft can be replied to: a forged key cannot
    // promote an email that never went out.
    await stopTouchesAfterReply(tx, tenantId, draft.companyId, { draftId: draft.id, replyType: input.reply_type ?? null });
  }

  // 6. Emit an app_events row so the ecosystem hub sees the submission.
  await tx.appEvent.create({
    data: {
      tenantId,
      sourceApp,
      eventType: "lead.submitted",
      payload: input as unknown as Prisma.InputJsonValue,
      companyId,
      personId,
    },
  });

  // NB: the new-lead follow-up task is no longer created here. It is now driven
  // by the task-automation rule engine (a seeded "lead_created → create_task"
  // rule), fired by the caller via runAutomations() AFTER this transaction
  // commits — so an automation failure can never roll back the lead intake.

  return {
    leadId: lead.id,
    campaign,
    deduped: false,
    draftId: draft?.id ?? null,
    tier,
    companyId,
    personId,
    companyReused,
    personReused,
  };
}
