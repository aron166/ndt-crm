import { db } from "@/lib/db";
import { openChecks } from "@/lib/leads/do-not-call";
import { sourceLabel } from "@/lib/leads/sources";
import { ReplyDecision } from "../../_today/ReplyDecision";
import today from "../../_today/today.module.css";
import { serializeDates } from "@/lib/serialize";
import { getEntityHistory } from "@/app/actions/audit";
import { getLeadStatuses, getQuestionModel, getScriptVariants } from "@/lib/leads/queries";
import { answersFrom, answerSourcesFrom } from "@/lib/leads/qualification";
import { firstContactByLead } from "@/lib/leads/first-contact-query";
import { minutesToFirstContact } from "@/lib/leads/first-contact";
import { INTENT_LABEL, callWindowLabel } from "@/lib/leads/intake-notify";
import { LazyLeadDetailClient, LazyLeadOffersPanel } from "./LazyLead";
import { loadDeal } from "@/lib/leads/deal";
import { offerTypeOf } from "@/lib/leads/lifecycle";
import { getActor } from "@/lib/actor";
import { CALL_LOGGED, pendingProposal } from "@/lib/leads/proposals";
import { ProposalAnswer } from "./v2/ProposalAnswer";

const TENANT_ID = 1;

/** One lead with everything that can be done on it: as its own page, or beside the table. Null = no such lead here. */
export async function LeadDetail({ leadId, closeHref }: { leadId: number; closeHref?: string }) {
  const lead = await db.lead.findFirst({
    where: { id: leadId, tenantId: TENANT_ID },
    include: {
      company: { select: { id: true, name: true, city: true, website: true } },
      contact: {
        select: {
          id: true, role: true, email: true, phone: true,
          person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        },
      },
    },
  });
  if (!lead) return null;

  const personId = lead.contact?.person?.id ?? null;

  const [interactions, auditEntries, statuses, users, openTasks, questionModel, scriptVariants, callTypeGroups, offers, documents, statusHistory, datedTasks, deal, checks, actor, proposal, edits] = await Promise.all([
    // Per-lead touches first-class (leadId), plus the person/company timeline
    // so older/company-level history still shows. Newest first, bounded.
    db.interaction.findMany({
      where: {
        tenantId: TENANT_ID,
        OR: [
          { leadId },
          ...(lead.companyId ? [{ companyId: lead.companyId }] : []),
          ...(personId ? [{ personId }] : []),
        ],
      },
      select: {
        id: true, type: true, direction: true, outcome: true, notes: true,
        occurredAt: true, leadId: true, autoConfidence: true, supersedesInteractionId: true,
        person: { select: { id: true, firstName: true, lastName: true } },
        user: { select: { name: true } },
      },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    getEntityHistory("lead", leadId),
    getLeadStatuses(TENANT_ID),
    // A lead already owned by a @system user keeps that owner in the select.
    db.user.findMany({ where: { tenantId: TENANT_ID, OR: [{ email: { not: { endsWith: "@system" } } }, { assignedLeads: { some: { id: leadId, tenantId: TENANT_ID } } }] }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.task.findMany({
      where: { tenantId: TENANT_ID, leadId, status: { in: ["created", "in_progress"] } },
      select: { id: true, title: true, dueDate: true, startsAt: true, type: true, assignedTo: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
      take: 20,
    }),
    getQuestionModel(TENANT_ID),
    getScriptVariants(TENANT_ID),
    db.interaction.groupBy({
      by: ["callType"],
      where: { tenantId: TENANT_ID, leadId, type: "call", supersededBy: { none: {} } },
      _count: { _all: true },
    }),
    db.quote.findMany({
      where: { tenantId: TENANT_ID, leadId, template: { not: null } },
      select: { id: true, quoteNumber: true, template: true, status: true, netAmount: true, createdAt: true, sentAt: true, acceptedAt: true },
      orderBy: { id: "desc" },
    }),
    db.leadDocument.findMany({
      where: { tenantId: TENANT_ID, leadId },
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, number: true, createdAt: true },
    }),
    // Read-only inputs for the single timeline.
    db.leadStatusHistory.findMany({
      where: { tenantId: TENANT_ID, leadId },
      select: { id: true, fromStatus: true, toStatus: true, event: true, at: true, actorUser: { select: { name: true } } },
      orderBy: { at: "desc" },
      take: 50,
    }),
    db.task.findMany({
      where: { tenantId: TENANT_ID, leadId, dueDate: { not: null }, OR: [{ status: { in: ["created", "in_progress"] } }, { type: "meeting" }] },
      select: { id: true, title: true, type: true, status: true, dueDate: true },
      orderBy: { dueDate: "desc" },
      take: 30,
    }),
    loadDeal(TENANT_ID, lead),
    openChecks(TENANT_ID),
    getActor(TENANT_ID),
    pendingProposal(TENANT_ID, leadId),
    db.leadEvent.findMany({
      where: { tenantId: TENANT_ID, leadId, kind: "changed" },
      select: { id: true, at: true, changes: true, actorUserId: true, actorAgentId: true }, orderBy: { at: "desc" }, take: 100,
    }),
  ]);
  const check = checks.find((c) => c.id === leadId);
  const held = check != null && check.proposalId == null;

  const firstContactMin = minutesToFirstContact(
    lead.createdAt,
    (await firstContactByLead(TENANT_ID, [{ id: leadId, companyId: lead.companyId, personId, createdAt: lead.createdAt }])).get(leadId) ?? null,
  );

  const qa = answersFrom(lead.qualification);
  const cf = (lead.customFields ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const callWindow = str(qa.call_window) ?? str(cf.call_window);
  const town = str(qa.location);
  // PROPOSAL copy: the key-fact captions. Only facts that are present are listed.
  const keyFacts = [
    lead.intent ? { label: "Szándék", value: INTENT_LABEL[lead.intent] ?? lead.intent } : null,
    lead.buyerType ? { label: "Ügyfél", value: lead.buyerType === "company" ? "cég" : lead.buyerType === "private" ? "magánszemély" : lead.buyerType } : null,
    callWindow ? { label: "Hívható", value: callWindowLabel(callWindow) } : null,
    town ? { label: "Település", value: town } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);

  const papers = offers.map((o) => ({ ...o, netAmount: o.netAmount != null ? Number(o.netAmount) : null }));

  return (
    <div className="mount">
      <LazyLeadDetailClient
        key={leadId}
        closeHref={closeHref}
        caller={users.find((u) => u.id === actor.userId)?.name ?? null}
        edits={serializeDates(edits)}
        check={!held && proposal ? (
          <section className={today.checkNote} aria-label="Lezárási javaslat">
            {/* PROPOSAL copy */}
            <p>{proposal.proposedBy === "explee" ? "A levele" : proposal.proposedBy === CALL_LOGGED ? "A hívás" /* PROPOSAL copy */ : sourceLabel(proposal.proposedBy, null)} szerint nem kéri. Lezárjuk?</p>
            {proposal.note && <blockquote className={today.reply}>{proposal.note}</blockquote>}
            <ProposalAnswer id={proposal.id} name={lead.company?.name ?? lead.subject ?? `#${leadId}`} />
          </section>
        ) : held && (
          <section className={today.checkNote} aria-label="Ellenőrzésre vár">
            {/* PROPOSAL copy */}
            <p>Ez a válasz még ellenőrzésre vár. Lead lesz belőle?</p>
            <ReplyDecision leadId={leadId} name={lead.company?.name ?? lead.subject ?? `#${leadId}`} />
          </section>
        )}
        keyFacts={keyFacts}
        firstContactMin={firstContactMin}
        lead={serializeDates({
          ...lead,
          ...(check ? { nextAction: null, nextDue: null } : {}), // no call is owed before the check
          offerType: offerTypeOf(lead),
          estimatedValue: lead.estimatedValue != null ? Number(lead.estimatedValue) : null,
          customFields: (lead.customFields ?? null) as Record<string, unknown> | null,
        })}
        interactions={serializeDates(interactions)}
        auditEntries={serializeDates(auditEntries)}
        statuses={statuses}
        users={users}
        openTasks={serializeDates(openTasks)}
        questions={questionModel.questions}
        questionSets={questionModel.sets}
        qualification={answersFrom(lead.qualification)}
        answerSources={answerSourcesFrom(lead.answerSources)}
        scriptVariants={scriptVariants}
        callTypeCounts={callTypeGroups.map((g) => ({ callType: g.callType, count: g._count._all }))}
        statusHistory={serializeDates(statusHistory)}
        datedTasks={serializeDates(datedTasks)}
        offers={serializeDates(papers)}
        deal={deal}
        documents={serializeDates(documents)}
        // The booking API refuses a lead that is not open (409), so a closed lead gets the note, not the search.
        leadOpen={lead.outcome === "open" && lead.convertedDealId == null}
        offersPanel={<LazyLeadOffersPanel leadId={leadId} offers={serializeDates(papers)} documents={serializeDates(documents)} />}
      />
    </div>
  );
}
