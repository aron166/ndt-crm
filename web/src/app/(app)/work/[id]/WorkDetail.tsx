"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, MapPin, MoreHorizontal, Phone } from "lucide-react";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { WorkTrack } from "@/components/sale-line/SaleLine";
import { workStepAction, type WorkStep } from "@/app/actions/work";
import type { BookingKind } from "@/lib/booking/priority";
import { DOCUMENT_TITLE, type DocumentKind } from "@/lib/documents/document";
import { en } from "@/lib/en";
import { visitLabel } from "@/lib/leads/next-move";
import { money } from "@/lib/money";
import { telHref } from "@/lib/phone";
import { useBusy } from "@/lib/use-busy";
import { formatDate, formatDateTime, fullName } from "@/lib/utils";
import { ACCEPTED_VIA_LABEL, dueOf, EVENT_LABEL, isFinished, isFree, placeLabel, placeOf, stepOf, visitIsDue, whatIs, workMoves, type AcceptedVia, type WorkFacts, type WorkMove } from "@/lib/work/work";
import { NextStepStrip } from "../../leads/[id]/detail/NextStepStrip";
import { BookingDrawer } from "../../leads/[id]/v2/BookingDrawer";
import { Fold } from "../../leads/[id]/v2/Fold";
import s from "../../leads/[id]/v2/lead2.module.css";
import { AddPaper } from "./AddPaper";
import { StepForm, type Asks } from "./StepForm";

type When = string | Date;
export interface WorkView {
  id: number; title: string; leadId: number; leadTitle: string | null; leadOpen: boolean;
  company: { id: number; name: string; city: string | null } | null;
  person: { id: number; firstName: string; lastName: string } | null;
  ownerId: number | null; phone: string | null; email: string | null;
  acceptedAt: When; acceptedVia: string; acceptedNote: string | null; acceptedBy: string | null;
  invoiceNumber: string | null; cancelReason: string | null;
  quote: { id: number; quoteNumber: string } | null;
  documents: { id: number; kind: string; number: string; createdAt: When }[];
  /** Signed papers as a photo or a PDF. */
  papers: { id: number; name: string; at: When }[];
  events: { id: number; event: string; note: string | null; at: When; by: string | null }[];
  visits: { id: number; at: number }[];
  site: string | null;
}

/** These ask one thing first; every other step is one tap. */
const ASKS: Partial<Record<WorkMove["key"], Asks>> = { start: "start", invoice: "invoice", cancel: "cancel", date: "date", note: "note" };
const BOOKING: Record<WorkFacts["kind"], { kind: BookingKind; kinds: BookingKind[] }> = {
  demo: { kind: "single_machine_demo", kinds: ["single_machine_demo", "multi_unit_demo"] },
  service: { kind: "job", kinds: ["job"] }, rental: { kind: "job", kinds: ["job"] }, purchase: { kind: "job", kinds: ["job"] },
};
const EVENTS_SHOWN = 8;

/** One job: whose, how far, one main button. The sale it came from is a link away and has none of this. */
export function WorkDetail({ work, facts, users, next, paymentDays }: { /** Days to pay, as this business set it. */ paymentDays: number; work: WorkView; facts: WorkFacts; users: { id: number; name: string }[]; /** The job is over: what we do next with this customer. */ next?: React.ReactNode }) {
  const router = useRouter();
  const [asking, setAsking] = useState<Asks | null>(null);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [pending, run] = useBusy();

  const person = work.person ? fullName(work.person.firstName, work.person.lastName) : null;
  const moves = workMoves(facts);
  const due = dueOf(facts);
  const tel = telHref(work.phone);
  // The demo is over and its sale is still open: what comes next is there.
  const backToSale = facts.kind === "demo" && work.leadOpen && (facts.doneAt != null || facts.cancelledAt != null);

  function step(what: WorkStep) {
    setError(null);
    run(async () => {
      try {
        const res = await workStepAction(work.id, what);
        if ("error" in res) { setError(res.error); return; }
        setAsking(null);
        router.refresh();
      } catch {
        setError("Could not save. Try again.");
      }
    });
  }

  function go(m: WorkMove) {
    setError(null);
    if (ASKS[m.key]) return setAsking(ASKS[m.key]!);
    if (m.key === "book") return setBooking(true);
    if (m.key === "sign") return router.push(`/work/${work.id}/signoff`);
    // A visit that is still ahead cannot have been held: most likely the wrong button.
    if (m.key === "done" && facts.visitAt && !visitIsDue(facts.visitAt, new Date()) && !confirm(`The booked time is still ahead (${visitLabel({ id: 0, at: facts.visitAt.getTime() })}). Mark it as done and cancel that time?`)) return;
    if (m.key === "done" || m.key === "paid" || m.key === "undo") step({ do: m.key });
  }

  const price = facts.net == null ? "No price" : isFree(facts) ? "Free" : `${money(facts.net)} net`;
  const payment = facts.paidAt ? `paid ${formatDate(facts.paidAt)}` : facts.paymentDue && `due ${formatDate(facts.paymentDue)}`;
  const events = all ? work.events : work.events.slice(0, EVENTS_SHOWN);

  return (
    <>
    <PageHeader at="/work" record={work.company?.name ?? person ?? work.title} />
    <Sheet pad>
    <div className={s.page}>
      <section className={s.top} aria-label="The job and the next step">
        <div className={s.who}>
          <div className={s.chips}>
            <WorkTrack place={placeOf(facts)} label={placeLabel(facts)} />
            <span className={s.menu}>
              <DropdownMenu>
                <DropdownMenuTrigger className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Job actions"><MoreHorizontal size={18} /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
                  {moves.more.map((m) => <DropdownMenuItem key={m.key} disabled={pending} onClick={() => go(m)}>{m.label}</DropdownMenuItem>)}
                  <DropdownMenuItem onClick={() => setAsking("note")}>Add a note</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push(`/leads/${work.leadId}`)}>Open the opportunity</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          </div>
          <h2 className={s.name}>{work.company ? <Link href={`/companies/${work.company.id}`}>{work.company.name}</Link> : work.person ? <Link href={`/persons/${work.person.id}`}>{person}</Link> : work.title}</h2>
          <p className={s.sub}>{whatIs(work.title, facts.kind)}{work.company && work.person && <>, <Link href={`/persons/${work.person.id}`}>{person}</Link></>}</p>
          {(tel || work.email) && (
            <div className={s.reach}>
              {tel && <a href={tel} className={s.phone}><Phone size={16} aria-hidden />{work.phone}</a>}
              {work.email && <a href={`mailto:${work.email}`}><Mail size={16} aria-hidden />{work.email}</a>}
            </div>
          )}
        </div>
        <div className={s.facts}>
          <div className={s.fact}><span>Price</span><span>{price}</span></div>
          {facts.visitAt && !facts.doneAt && <div className={s.fact}><span>Booked for</span><span>{visitLabel({ id: 0, at: facts.visitAt.getTime() })}</span></div>}
          {work.site && !facts.doneAt && <div className={s.fact}><span>Site</span><span><MapPin size={14} aria-hidden style={{ display: "inline", verticalAlign: "-2px" }} /> {work.site}</span></div>}
          {facts.doneAt && <div className={s.fact}><span>Done</span><span>{formatDate(facts.doneAt)}</span></div>}
          {facts.invoicedAt && <div className={s.fact}><span>Invoice</span><span>{work.invoiceNumber ?? "Sent"}{payment && <>, <span style={{ whiteSpace: "nowrap" }}>{payment}</span></>}</span></div>}
          {work.cancelReason && <div className={s.fact}><span>Cancelled because</span><span>{work.cancelReason}</span></div>}
        </div>
        {error && <p className={s.error} role="alert">{error}</p>}
        {asking ? <StepForm key={asking} asks={asking} due={due} paymentDays={paymentDays} pending={pending} onSave={step} onCancel={() => { setError(null); setAsking(null); }} /> : (
          <>
            {!isFinished(facts) && <NextStepStrip status={placeOf(facts)} nextAction={stepOf(facts)} nextDue={due} attempts={0} />}
            {backToSale && <Link href={`/leads/${work.leadId}`} className={`${s.move} ${s.moveMain}`}>Ask what they decided</Link>}
            {moves.main ? (
              <div className={s.moves}>
                <button type="button" className={`${s.move} ${backToSale ? "" : s.moveMain}`} disabled={pending} onClick={() => go(moves.main!)}>{moves.main.label}</button>
                {moves.quiet.length > 0 && <div className={s.quiet}>{moves.quiet.map((m) => <button key={m.key} type="button" className={s.move} disabled={pending} onClick={() => go(m)}>{m.label}</button>)}</div>}
              </div>
            ) : !backToSale && <p className={s.last}>{facts.cancelledAt ? "Cancelled, nothing left to do." : "Finished, nothing left to do."}</p>}
          </>
        )}
        {next}
      </section>

      <div className={s.side}>
        <Fold title="What was agreed" count={0} open>
          <div className={s.facts}>
            <div className={s.fact}><span>Accepted</span><span>{formatDate(work.acceptedAt)}</span></div>
            <div className={s.fact}><span>How they said yes</span><span>{ACCEPTED_VIA_LABEL[work.acceptedVia as AcceptedVia | "before"] ?? work.acceptedVia}</span></div>
            {work.acceptedBy && <div className={s.fact}><span>Confirmed by</span><span>{work.acceptedBy}</span></div>}
          </div>
          {work.acceptedNote && <p className={s.asked}>{work.acceptedNote}</p>}
          <Link href={`/leads/${work.leadId}`} className={s.link}>{work.leadTitle ? `The opportunity: ${work.leadTitle}` : "Open the opportunity"}</Link>
        </Fold>
        <Fold title="Papers" count={work.documents.length + work.papers.length + (work.quote ? 1 : 0)} open>
          {work.documents.length + work.papers.length === 0 && !work.quote ? <p className={s.muted}>No papers yet.</p> : (
            <ul className={s.papers}>
              {work.quote && <Paper href={`/leads/${work.leadId}/offers/${work.quote.id}/pdf`} title="Offer" facts={work.quote.quoteNumber} />}
              {work.documents.map((d) => <Paper key={d.id} href={`/leads/${work.leadId}/documents/${d.id}/pdf`} title={en(DOCUMENT_TITLE[d.kind as DocumentKind] ?? d.kind)} facts={`${d.number} · ${formatDateTime(d.createdAt)}`} />)}
              {work.papers.map((p) => <Paper key={`p${p.id}`} href={`/work/${work.id}/papers/${p.id}`} open="Open" title={p.name} facts={formatDateTime(p.at)} />)}
            </ul>
          )}
          {work.acceptedVia === "signed" && work.papers.length === 0 && <p className={s.muted}>They signed a paper. Add a photo or a scan of it here.</p>}
          <AddPaper workId={work.id} />
        </Fold>
        <Fold title="History" count={work.events.length} open>
          <ul className={s.papers}>
            {events.map((e) => (
              <li key={e.id} className={s.paper}>
                <span className={s.paperMain}>
                  <strong>{EVENT_LABEL[e.event] ?? e.event}</strong>
                  {e.note && <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{e.note}</span>}
                  <span className={s.last}>{[e.by, formatDateTime(e.at)].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
          {!all && work.events.length > EVENTS_SHOWN && <button type="button" className={`${s.linkBtn} ${s.more}`} onClick={() => setAll(true)}>Earlier ({work.events.length - EVENTS_SHOWN})</button>}
        </Fold>
        <Fold title="Owner" count={0}>
          <label className={s.field}>
            Who does this job
            <select className={s.select} value={work.ownerId ?? ""} disabled={pending} onChange={(e) => e.target.value && step({ do: "owner", userId: Number(e.target.value) })}>
              {work.ownerId == null && <option value="">none</option>}
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </label>
        </Fold>
      </div>

      <BookingDrawer
        open={booking}
        kind={BOOKING[facts.kind].kind}
        kinds={BOOKING[facts.kind].kinds}
        leadId={work.leadId}
        workId={work.id}
        leadOpen={!isFinished(facts) && !facts.doneAt}
        openFor={(_kind, now) => {
          // The one it can move: the next one ahead, else the one whose time passed.
          const old = work.visits.filter((v) => v.at > now).sort((a, b) => a.at - b.at)[0] ?? work.visits.at(-1) ?? null;
          return { old, keep: work.visits.filter((v) => v !== old && v.at > now).map((v) => v.id) };
        }}
        eventFor={() => undefined}
        onClose={() => setBooking(false)}
        onBooked={() => setBooking(false)}
      />
    </div>
    </Sheet>
    </>
  );
}

function Paper({ href, title, facts, open = "PDF" }: { href: string; title: string; facts: string; open?: string }) {
  return (
    <li className={s.paper}>
      <span className={s.paperMain}><strong style={{ overflowWrap: "anywhere" }}>{title}</strong><span className={s.last}>{facts}</span></span>
      <a href={href} target="_blank" rel="noreferrer" className={s.link} aria-label={`${open}: ${title}`}>{open}</a>
    </li>
  );
}
