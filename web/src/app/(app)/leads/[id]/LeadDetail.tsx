import { db } from "@/lib/db";
import { en } from "@/lib/en";
import { openChecks } from "@/lib/leads/do-not-call";
import { sourceLabel } from "@/lib/leads/sources";
import { ReplyDecision } from "../../_today/ReplyDecision";
import { customerMoney } from "@/lib/work/customer-money";
import ask from "@/components/customer/record.module.css";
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
import { stepDues } from "@/lib/leads/step-due";
import { standings } from "@/lib/opportunities/standing";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";
import { colleagues, peopleOn } from "@/lib/opportunities/people";
import { getActor } from "@/lib/actor";
import { CALL_LOGGED, pendingProposal } from "@/lib/leads/proposals";
import { ProposalAnswer } from "./v2/ProposalAnswer";
import { works } from "@/lib/work/read";
import { Jobs } from "@/components/work/Jobs";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { OwnFields } from "@/components/own-fields/OwnFields";
import { ownValues } from "@/lib/own-fields";
import { ownFields } from "@/lib/sales-setup";
import { familyFirst } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";
import { everInTenant, worksInTenant } from "@/lib/access/membership";

/** One lead with everything that can be done on it: as its own page, or beside the table. Null = no such lead here. */
export async function LeadDetail({ leadId, closeHref }: { leadId: number; closeHref?: string }) {
  const tenantId = await currentTenantId();
  const lead = withMain(await db.lead.findFirst({
    where: { id: leadId, tenantId },
    include: {
      people: MAIN_PERSON,
      company: { select: { id: true, name: true, city: true, website: true } },
      contact: {
        select: {
          id: true, role: true, email: true, phone: true,
          person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } },
        },
      },
    },
  }));
  if (!lead) return null;

  const personId = lead.contact?.person?.id ?? null;

  const [interactions, auditEntries, statuses, users, everyone, openTasks, questionModel, scriptVariants, callTypeGroups, offers, documents, statusHistory, datedTasks, deal, checks, actor, proposal, edits, people, others, jobs, money, dueOf, won] = await Promise.all([
    // Per-lead touches first-class (leadId), plus the person/company timeline
    // so older/company-level history still shows. Newest first, bounded.
    db.interaction.findMany({
      where: {
        tenantId,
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
    getLeadStatuses(tenantId),
    // A lead already owned by a @system user keeps that owner in the select.
    db.user.findMany({ where: { OR: [{ ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, { assignedLeads: { some: { id: leadId, tenantId } } }] }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    // Names for the history: also the people who no longer work here.
    db.user.findMany({ where: everInTenant(tenantId), select: { id: true, name: true } }),
    db.task.findMany({
      where: { tenantId, leadId, status: { in: ["created", "in_progress"] } },
      select: { id: true, title: true, dueDate: true, startsAt: true, type: true, setMembership: true, assignedTo: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
      take: 20,
    }),
    getQuestionModel(tenantId),
    getScriptVariants(tenantId),
    db.interaction.groupBy({
      by: ["callType"],
      where: { tenantId, leadId, type: "call", supersededBy: { none: {} } },
      _count: { _all: true },
    }),
    db.quote.findMany({
      where: { tenantId, leadId, template: { not: null } },
      select: { id: true, quoteNumber: true, template: true, status: true, netAmount: true, createdAt: true, sentAt: true, acceptedAt: true, work: { select: { id: true } } },
      orderBy: { id: "desc" },
    }),
    db.leadDocument.findMany({
      where: { tenantId, leadId },
      orderBy: { createdAt: "desc" },
      select: { id: true, kind: true, number: true, createdAt: true },
    }),
    // Read-only inputs for the single timeline.
    db.leadStatusHistory.findMany({
      where: { tenantId, leadId },
      select: { id: true, fromStatus: true, toStatus: true, event: true, note: true, at: true, actorUser: { select: { name: true } } },
      orderBy: { at: "desc" },
      take: 50,
    }),
    db.task.findMany({
      where: { tenantId, leadId, dueDate: { not: null }, OR: [{ status: { in: ["created", "in_progress"] } }, { type: "meeting" }] },
      select: { id: true, title: true, type: true, status: true, dueDate: true },
      orderBy: { dueDate: "desc" },
      take: 30,
    }),
    loadDeal(tenantId, lead),
    openChecks(tenantId),
    getActor(tenantId),
    pendingProposal(tenantId, leadId),
    db.leadEvent.findMany({
      where: { tenantId, leadId, kind: "changed" },
      select: { id: true, at: true, changes: true, actorUserId: true, actorAgentId: true }, orderBy: { at: "desc" }, take: 100,
    }),
    peopleOn(tenantId, leadId),
    colleagues(tenantId, lead.companyId, leadId),
    works(tenantId, { leadId }),
    lead.companyId ? customerMoney(tenantId, { companyId: lead.companyId }, new Date()) : null,
    stepDues(tenantId, [leadId]),
    lead.outcome === "won" ? standings(tenantId, [{ id: leadId, status: "won", outcome: "won" }]) : null,
  ]);
  const check = checks.find((c) => c.id === leadId);
  const held = check != null && check.proposalId == null;

  const firstContactMin = minutesToFirstContact(
    lead.createdAt,
    (await firstContactByLead(tenantId, [{ id: leadId, companyId: lead.companyId, personId, createdAt: lead.createdAt }])).get(leadId) ?? null,
  );

  const qa = answersFrom(lead.qualification);
  const cf = (lead.customFields ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const callWindow = str(qa.call_window) ?? str(cf.call_window);
  const town = str(qa.location);
  // Only facts that are present are listed.
  const keyFacts = [
    lead.intent ? { label: "Intent", value: en(INTENT_LABEL[lead.intent] ?? lead.intent) } : null,
    lead.buyerType ? { label: "Customer", value: lead.buyerType === "company" ? "Company" : lead.buyerType === "private" ? "Private person" : lead.buyerType } : null,
    callWindow ? { label: "Call window", value: en(callWindowLabel(callWindow)) } : null,
    town ? { label: "Town", value: town } : null,
  ].filter((f): f is { label: string; value: string } => f !== null);

  const fields = await ownFields(tenantId);
  const papers = offers.map(({ work, ...o }) => ({ ...o, hasJob: work != null, netAmount: o.netAmount != null ? Number(o.netAmount) : null }));

  return (
    <LazyLeadDetailClient
        key={leadId}
        closeHref={closeHref}
        caller={users.find((u) => u.id === actor.userId)?.name ?? null}
        edits={serializeDates(edits)}
        check={!held && proposal ? (
          <section className={ask.ask} aria-label="Proposal to close">
            <p>Not wanted, according to {proposal.proposedBy === "explee" ? "their email" : proposal.proposedBy === CALL_LOGGED ? "the call" : sourceLabel(proposal.proposedBy, null)}. Close it?</p>
            {proposal.note && <blockquote>{proposal.note}</blockquote>}
            <ProposalAnswer id={proposal.id} name={lead.company?.name ?? lead.subject ?? `#${leadId}`} />
          </section>
        ) : held && (
          <section className={ask.ask} aria-label="Waiting for a check">
            <p>This reply is still waiting for a check. Is it a lead?</p>
            <ReplyDecision leadId={leadId} name={lead.company?.name ?? lead.subject ?? `#${leadId}`} />
          </section>
        )}
        keyFacts={keyFacts}
        agreed={won?.get(leadId)?.offer ?? null}
        firstContactMin={firstContactMin}
        lead={serializeDates({
          ...lead,
          nextDue: dueOf(lead),
          ...(check ? { nextAction: null, nextDue: null } : {}), // no call is owed before the check
          offerType: offerTypeOf(lead),
          estimatedValue: lead.estimatedValue != null ? Number(lead.estimatedValue) : null,
          customFields: (lead.customFields ?? null) as Record<string, unknown> | null,
        })}
        interactions={serializeDates(interactions)}
        auditEntries={serializeDates(auditEntries)}
        statuses={statuses}
        users={users}
        everyone={everyone}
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
        own={fields.opportunity.length > 0 && <OwnFields on="opportunity" id={leadId} fields={fields.opportunity} values={ownValues(lead.customFields)} />}
        next={lead.outcome === "lost" && (lead.company
          ? <NextStepOf of={{ companyId: lead.company.id }} name={lead.company.name} />
          : personId != null && <NextStepOf of={{ personId }} name={familyFirst(lead.contact!.person) ?? "No name"} />)}
        jobs={<Jobs rows={jobs} />}
        documents={serializeDates(documents)}
        // The booking API refuses a lead that is not open (409), so a closed lead gets the note, not the search.
        people={people}
        money={money}
        colleagues={others}
        leadOpen={lead.outcome === "open" && lead.convertedDealId == null}
        offersPanel={<LazyLeadOffersPanel leadId={leadId} offers={serializeDates(papers)} documents={serializeDates(documents)} open={lead.outcome === "open"} />}
      />
  );
}
