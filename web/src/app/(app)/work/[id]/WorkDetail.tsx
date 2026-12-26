"use client";

import Link from "next/link";
import { Banknote, CalendarCheck, CalendarClock, Check, FileText, NotebookText, Receipt, Signature, Undo2, X, type LucideIcon } from "lucide-react";
import { CallLink } from "@/components/customer/CallLink";
import { InPage } from "@/components/customer/InPage";
import { LogField } from "@/components/customer/LogField";
import { Papers } from "@/components/customer/Papers";
import { PhoneBar } from "@/components/customer/PhoneBar";
import bar from "@/components/customer/phone-bar.module.css";
import t from "@/components/customer/record.module.css";
import { Timeline } from "@/components/customer/Timeline";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import type { BookingKind } from "@/lib/booking/priority";
import { DOCUMENT_TITLE, type DocumentKind } from "@/lib/documents/document";
import { en } from "@/lib/en";
import { money } from "@/lib/money";
import { telHref } from "@/lib/phone";
import { shortDate } from "@/lib/short-date";
import { familyFirst } from "@/lib/utils";
import { EVENT_LABEL, isFinished, workMoves, type WorkFacts, type WorkMove } from "@/lib/work/work";
import { BookingDrawer } from "../../leads/[id]/v2/BookingDrawer";
import { AddPaper } from "./AddPaper";
import { StepForm, STEP_TITLE } from "./StepForm";
import { useWork } from "./useWork";
import type { WorkView } from "./work-types";
import { WorkBand } from "./WorkBand";
import { WorkMenu } from "./WorkMenu";
import { WorkRail } from "./WorkRail";

const BOOKING: Record<WorkFacts["kind"], { kind: BookingKind; kinds: BookingKind[] }> = {
  demo: { kind: "single_machine_demo", kinds: ["single_machine_demo", "multi_unit_demo"] },
  service: { kind: "job", kinds: ["job"] }, rental: { kind: "job", kinds: ["job"] }, purchase: { kind: "job", kinds: ["job"] },
};
const ICON: Record<string, LucideIcon> = { booked: CalendarCheck, date: CalendarClock, signed: Signature, invoiced: Receipt, paid: Banknote, note: NotebookText, paper: FileText, cancelled: X, undone: Undo2 };

/** What is done, not how it stands: "Paid" is also the last stage. */
const inWords = (m: WorkMove): WorkMove => (m.key === "paid" ? { ...m, label: "Mark paid" } : m);

/** One job: whose, how far, one main button. The sale it came from is a link away and has none of this. */
export function WorkDetail({ work, facts, users, next, paymentDays }: {
  work: WorkView; facts: WorkFacts; users: { id: number; name: string }[];
  /** Days to pay, as this business set it. */
  paymentDays: number;
  /** The job is over: what we do next with this customer. */
  next?: React.ReactNode;
}) {
  const x = useWork(work.id, facts), moves = workMoves(facts), now = new Date(), day = (d: string | Date) => shortDate(new Date(d), now);
  const all = [...moves.quiet, ...moves.more].map(inWords), main = moves.main && inWords(moves.main);
  // The demo is over and its sale is still open: what comes next is there.
  const backToSale = facts.kind === "demo" && work.leadOpen && (facts.doneAt != null || facts.cancelledAt != null);
  // Another time for what is booked, else another day for what is planned.
  const change = all.find((m) => m.key === "book" && facts.visitAt) ?? all.find((m) => m.key === "date");
  const canCall = telHref(work.phone) != null;
  const name = work.company?.name ?? familyFirst(work.person) ?? work.title;
  /** The step of the job; `first`: the dark one. */
  const stepButton = (first: boolean) => main && <button type="button" className={first ? "btn primary" : "btn"} disabled={x.pending} onClick={() => x.go(main)}>{main.key === "paid" && <Check aria-hidden />}<span>{main.label}</span></button>;
  const ask = (first: boolean) => <Link href={`/leads/${work.leadId}`} className={first ? "btn primary" : "btn"}><span>Ask what they decided</span></Link>;
  const nextButton = backToSale ? ask : stepButton;
  return (
    <>
      <PageHeader at="/work" named record={name} quiet={<><WorkMenu moves={all} leadId={work.leadId} pending={x.pending} onGo={x.go} />{backToSale && !x.asking && stepButton(false)}</>} main={!x.asking && (backToSale || main) ? <span className={bar.elsewhere}>{nextButton(true)}</span> : undefined} />
      <Sheet>
        <WorkBand work={work} facts={facts} next={next} onChange={change && (() => x.go(change))} />
        <Columns label="About the job" side={<WorkRail work={work} facts={facts} users={users} pending={x.pending} onOwner={(userId) => x.step({ do: "owner", userId })} />}>
          {x.error && <p className={t.error} role="alert">{x.error}</p>}
          {x.asking && (
            <InPage key={x.asking} label={STEP_TITLE[x.asking]} busy={x.pending} onClose={x.back}>
              <Section title={STEP_TITLE[x.asking]}>
                <StepForm asks={x.asking} bill={[facts.net != null && `${money(facts.net)} net`, name].filter(Boolean).join(", ")} due={facts.nextDue} paymentDays={paymentDays} pending={x.pending} onSave={x.step} onCancel={x.back} />
              </Section>
            </InPage>
          )}
          <Section title="Papers" count={work.documents.length + work.papers.length + (work.quote ? 1 : 0) || null} action={<AddPaper workId={work.id} />}>
            {work.acceptedVia === "signed" && work.papers.length === 0 && <p className={t.muted}>They signed a paper. Add a photo or a scan of it.</p>}
            <Papers rows={[
              ...(work.quote ? [{ key: "q", href: `/leads/${work.leadId}/offers/${work.quote.id}/pdf`, title: "Offer", number: work.quote.quoteNumber }] : []),
              ...work.documents.map((d) => ({ key: `d${d.id}`, href: `/leads/${work.leadId}/documents/${d.id}/pdf`, title: en(DOCUMENT_TITLE[d.kind as DocumentKind] ?? d.kind), number: d.number, date: day(d.createdAt) })),
              ...work.papers.map((p) => ({ key: `p${p.id}`, href: `/work/${work.id}/papers/${p.id}`, title: p.name, date: day(p.at), open: "Open" })),
            ]} />
          </Section>
          <Section title="History" count={work.events.length}>
            <LogField value={x.note} onChange={x.setNote} onNote={() => x.step({ do: "note", note: x.note })} pending={x.pending} />
            <Timeline items={work.events.map((e) => ({ id: String(e.id), icon: ICON[e.event] ?? Check, title: EVENT_LABEL[e.event] ?? e.event, by: e.by, at: e.at, body: e.event === "accepted" && e.note === work.acceptedNote ? null : e.note }))} />
          </Section>
        </Columns>
      </Sheet>
      {!x.asking && (backToSale || main || canCall) && (
        <PhoneBar>
          {canCall && <CallLink phone={work.phone!} />}
          {nextButton(!canCall)}
        </PhoneBar>
      )}
      <BookingDrawer
        open={x.booking} kind={BOOKING[facts.kind].kind} kinds={BOOKING[facts.kind].kinds} leadId={work.leadId} workId={work.id} leadOpen={!isFinished(facts) && !facts.doneAt}
        openFor={(_kind, at) => {
          // The one it can move: the next one ahead, else the one whose time passed.
          const old = work.visits.filter((v) => v.at > at).sort((a, b) => a.at - b.at)[0] ?? work.visits.at(-1) ?? null;
          return { old, keep: work.visits.filter((v) => v !== old && v.at > at).map((v) => v.id) };
        }}
        eventFor={() => undefined} onClose={() => x.setBooking(false)} onBooked={() => x.setBooking(false)}
      />
    </>
  );
}
