"use client";

import { useSearchParams } from "next/navigation";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { LogField } from "@/components/customer/LogField";
import { Timeline } from "@/components/customer/Timeline";
import t from "@/components/customer/record.module.css";
import { AUTO_OUTCOME_LABELS, isAutoOutcome } from "@/lib/calls/auto-outcome";
import { callGuide } from "@/lib/leads/call-guide";
import { formatMinutesEn } from "@/lib/leads/first-contact";
import { contradicts, kindOf, kindTargets, PAUSED, stoodAt } from "@/lib/leads/kinds";
import { leadPhones } from "@/lib/leads/lead-phone";
import { DEFAULT_TRANSITIONS, lostReasonLabel, offerTypeOf, RECALL_REASON_LABEL, type RecallReason } from "@/lib/leads/lifecycle";
import { isMachineSale } from "@/lib/leads/machine-sales";
import { nextMoves, offerLabelHu } from "@/lib/leads/next-move";
import { sourceLabel } from "@/lib/leads/sources";
import { isTier, TIER_LABEL } from "@/lib/leads/tier";
import { buildTimeline } from "@/lib/leads/timeline";
import { customerName } from "@/lib/opportunities/customer";
import { money as huf } from "@/lib/money";
import { familyFirst, formatDate, fullName } from "@/lib/utils";
import { withoutName } from "../../tasks/days";
import { boardHref } from "../view";
import { Answers } from "./v2/Answers";
import { Asked } from "./v2/Asked";
import { CallGuidePanel } from "./v2/CallGuidePanel";
import { KIND_ICON, whoIn } from "./v2/history";
import type { LeadProps, Row } from "./v2/lead-types";
import { LeadBand } from "./v2/LeadBand";
import { LeadBar } from "./v2/LeadBar";
import { LeadDialogs } from "./v2/LeadDialogs";
import { LeadForms, openForm } from "./v2/LeadForms";
import { LeadMenu } from "./v2/LeadMenu";
import { LeadRail } from "./v2/LeadRail";
import { MoveButton } from "./v2/MoveButton";
import { placeMoves } from "./v2/moves";
import { PaneBar } from "./v2/PaneBar";
import pane from "./v2/pane.module.css";
import { People } from "./v2/People";
import { sourceRows } from "./v2/source-rows";
import { useLead } from "./v2/useLead";

/** One opportunity with everything that can be done on it: its own page, or the pane beside the list. */
export function LeadDetailClient(p: LeadProps) {
  const { lead, deal, closeHref, interactions, users, people = [], colleagues = [] } = p;
  const params = useSearchParams(), from = params.get("from");
  const back = closeHref ? { href: closeHref } : from === "ma" ? { href: "/", label: "Dashboard" } : { href: from === "board" ? boardHref(params) : "/leads" };

  const cf = lead.customFields ?? {}, person = lead.contact?.person ?? null;
  const personName = person ? fullName(person.firstName, person.lastName) : null;
  const contactName = personName || (cf.contact_name as string | undefined) || null;
  const email = lead.contact?.email ?? person?.email ?? (cf.contact_email as string | undefined) ?? null;
  const [phone = null, otherPhone = null] = leadPhones(lead);
  const name = customerName(lead);
  const x = useLead({ lead, deal, email, backHref: back.href });
  const { status } = x;

  // A lost one stays workable: a call can be logged, it can be opened again.
  const closed = lead.outcome === "won" || lead.convertedDealId !== null, lost = status === "lost" || lead.outcome === "lost";
  const kind = kindOf({ status, outcome: lead.outcome, offerOut: deal.out != null, stood: stoodAt(p.statusHistory) });
  const why = RECALL_REASON_LABEL[lead.recallReason as RecallReason];
  const note = lost ? `Lost${lead.lostReason ? `: ${lostReasonLabel(lead.lostReason)}` : ""}`
    : status === PAUSED && lead.outcome === "open" && lead.recallDate ? [lead.nextDue && formatDate(lead.nextDue) === formatDate(lead.recallDate) ? "paused" : `paused until ${formatDate(lead.recallDate)}`, why].filter(Boolean).join(": ") : null;
  // Every stage the rules allow from here, except "offer_sent": only sending the offer leads there. The window asks for a reason where one is needed.
  const targets = closed ? [] : kindTargets(kind, [...new Set(DEFAULT_TRANSITIONS.filter((x) => x.from === status && x.to !== status && x.to !== "offer_sent").map((x) => x.to))])
    .map((to) => ({ kind: to.kind, onPick: () => x.setMoveTarget(to.stage) }));

  const moves = nextMoves(closed ? "won" : status, { ...deal, hasPhone: !!phone, hasEmail: !!email });
  const placed = placeMoves(moves), form = openForm(x, deal, closed);
  // What the next step is done by: its own move, or the call it was about.
  const onDone = closed || !moves.main || form || moves.main.kind === "work" || moves.main.kind === "contact" ? undefined
    : () => (moves.main!.kind === "call" || moves.main!.kind === "email" ? x.setMode("log") : x.runMove(moves.main!));

  const rawSubject = lead.serviceInterest || lead.subject;
  // A form's own code ("service_concrete") is not a subject.
  const subject = rawSubject && !/^[a-z0-9]+(_[a-z0-9]+)+$/.test(rawSubject) ? rawSubject : null;
  const asked = lead.message?.trim() || subject, named = new Set(people.flatMap((h) => [h.phone, h.email]));
  const facts: Row[] = [
    { label: "About", value: subject && subject !== asked ? subject : "" },
    { label: "Estimate", value: deal.out && lead.estimatedValue ? huf(lead.estimatedValue) : "" },
    { label: "Phone", value: phone && !named.has(phone) ? phone : "" },
    { label: "Other phone", value: otherPhone ?? "" },
    { label: "Email", value: email && !named.has(email) ? email : "" },
    { label: "Tier", value: isTier(lead.tier) ? `${lead.tier}, ${TIER_LABEL[lead.tier]}` : "" },
    { label: "Asked on", value: formatDate(lead.receivedDate ?? lead.createdAt) },
    { label: "First contact", value: p.firstContactMin != null ? `${formatMinutesEn(p.firstContactMin)} later` : "Not yet" },
    ...p.keyFacts,
    ...sourceRows({ ...lead, callTypeCounts: p.callTypeCounts }),
  ].filter((r) => r.value);

  const stageLabels = Object.fromEntries(p.statuses.map((d) => [d.key, d.label]));
  const timeline = buildTimeline({ ...p, users: p.everyone, tasks: p.datedTasks, stageLabels });
  const auto = new Map(interactions.filter((r) => r.leadId === lead.id && isAutoOutcome(r)).map((r) => [`i-${r.id}`, r]));
  const history = timeline.map((it) => {
    const parsed = auto.get(it.id);
    return {
      id: it.id, icon: KIND_ICON[it.kind], title: withoutName(it.title, [lead.company?.name, familyFirst(person), personName]), by: whoIn(it.meta), at: it.at, body: it.id === "form" && it.body === asked ? null : it.body,
      extra: parsed && (
        <>
          {AUTO_OUTCOME_LABELS.autoBadge}
          {!closed && <button type="button" className="btn-text" title={AUTO_OUTCOME_LABELS.autoBadgeHint.replace("{pct}", String(Math.round((parsed.autoConfidence ?? 0) * 100)))} onClick={() => x.setCorrecting(parsed.id)}>{AUTO_OUTCOME_LABELS.correct}</button>}
        </>
      ),
    };
  });

  const focusOwner = () => { const el = document.getElementById("lead-owner"); el?.scrollIntoView({ behavior: "smooth", block: "center" }); el?.focus({ preventScroll: true }); };
  const main = placed.main && !form && <MoveButton move={placed.main} main pending={x.moving} onRun={x.runMove} />;
  const quiet = (
    <>
      <LeadMenu moves={form ? [] : placed.menu} canMove={targets.length > 0} canClose={!lost && !closed} deleting={x.deleting} onRun={x.runMove}
        onEdit={() => x.setOpen("edit")} onOwner={focusOwner} onStage={() => x.setOpen("stage")} onClose={() => x.setMoveTarget("lost")} onDelete={x.remove} />
      {!form && placed.quiet.map((m) => <MoveButton key={m.key} move={m} pending={x.moving} onRun={x.runMove} />)}
    </>
  );

  const page = (
    <>
      {p.check}
      <LeadBand
        lead={lead} name={name} inPane={!!closeHref} contact={contactName ? { name: contactName, href: person && `/persons/${person.id}` } : null} phone={phone} email={email}
        kind={kind} note={note} agreed={p.agreed ?? null} offered={(deal.out ?? deal.draft)?.net ?? null} source={sourceLabel(lead.source, lead.sourceApp)}
        owner={users.find((u) => String(u.id) === x.assignedTo)?.name ?? null} asked={lead.receivedDate ?? lead.createdAt} closed={closed} step={lost ? p.next || null : p.check ? <></> : null} targets={targets}
        onDone={onDone} onCall={x.setMode} onSchedule={() => x.setOpen("schedule")} onEmail={() => x.setOpen("email")} onValue={() => x.setOpen("edit")}
        onContact={() => x.runMove({ key: "contact", label: "", kind: "contact" })}
      />
      <Columns label="About the opportunity" side={(
        <LeadRail lead={lead} money={p.money ?? null} people={<People leadId={lead.id} people={people} colleagues={colleagues} company={lead.company?.name ?? null} />} own={p.own} tasks={p.openTasks}
          users={users} assignedTo={x.assignedTo} assigning={x.assigning} onAssign={x.assign} ending={x.ending} onOutcome={x.setOutcome} onEdit={() => x.setOpen("edit")} facts={facts} />
      )}>
        {contradicts({ status, outcome: lead.outcome }) && <p className={t.error} role="note">The outcome and the stage disagree. Set the right stage.</p>}
        {x.said?.error && <p className={t.error} role="alert">{x.said.error}</p>}
        {x.said?.note && <p className={t.note} role="status">{x.said.note}</p>}
        {form && (
          <LeadForms x={x} form={form} lead={lead} deal={deal} guide={(
            <CallGuidePanel leadId={lead.id} answers={p.qualification} known={p.questions.map((q) => q.slug)} guide={callGuide({
              kind, offerType: offerTypeOf(lead), source: sourceLabel(lead.source, lead.sourceApp), caller: p.caller ?? null, offer: deal.out ? offerLabelHu(deal.out) : null,
              spoke: interactions.some((i) => i.leadId === lead.id && i.type === "call" && i.outcome && i.outcome !== "no_answer" && i.outcome !== "wrong_number"),
            })} />
          )} />
        )}
        {asked && <Asked text={asked} />}
        {p.jobs}
        <Section title="Offers and documents" count={p.offers.length + p.documents.length || null}>{p.offersPanel}</Section>
        <Answers leadId={lead.id} questions={p.questions} answerSources={p.answerSources} qualification={p.qualification} sets={p.questionSets} machineSale={isMachineSale(lead)} />
        <Section title="History" count={history.length}>
          {!form && <LogField value={x.callNote} onChange={x.setCallNote} onCall={closed ? undefined : () => x.setMode("log")} onNote={x.addNote} pending={x.savingNote} />}
          <Timeline items={history} />
        </Section>
      </Columns>
      <LeadDialogs x={x} lead={lead} name={name} personName={personName} email={email} deal={deal} leadOpen={p.leadOpen} targets={targets} statuses={p.statuses} scriptVariants={p.scriptVariants} />
    </>
  );
  const bar = !form && <LeadBar phone={phone} email={email} closed={closed || lost} onCall={closed ? undefined : () => x.setMode("call")} onSchedule={() => x.setOpen("schedule")} onEmail={() => x.setOpen("email")} onContact={() => x.runMove({ key: "contact", label: "", kind: "contact" })} />;
  // Beside the list it is a pane without a header of the page.
  if (closeHref) return <><div className={pane.pane}><PaneBar leadId={lead.id} closeHref={closeHref}>{main}{quiet}</PaneBar>{page}</div>{bar}</>;
  return <><PageHeader at="/leads" named record={name} back={back.href} backLabel={"label" in back ? back.label : undefined} quiet={quiet} main={main} /><Sheet>{page}</Sheet>{bar}</>;
}
