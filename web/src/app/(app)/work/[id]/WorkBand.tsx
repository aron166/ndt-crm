import Link from "next/link";
import { Mail } from "lucide-react";
import { CallLink } from "@/components/customer/CallLink";
import { StepLine } from "@/components/customer/StepLine";
import t from "@/components/customer/record.module.css";
import { Who } from "@/components/customer/Who";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { Sum } from "@/components/frame/Sum";
import { WorkStages } from "@/components/sale-line/WorkStages";
import { budapestDay } from "@/lib/day";
import { shortDate } from "@/lib/short-date";
import { fullName } from "@/lib/utils";
import { dueOf, isFinished, isFree, stepOf, whatIs, type WorkFacts } from "@/lib/work/work";
import type { WorkView } from "./work-types";
import value from "@/components/customer/value.module.css";

/** What is next with the job, whose it is, the money, and how far it is. */
export function WorkBand({ work, facts, next, onChange }: {
  work: WorkView; facts: WorkFacts;
  /** The job is over: what we do next with this customer. */
  next?: React.ReactNode;
  /** Another day or time for the next step; missing when there is nothing to move. */
  onChange?: () => void;
}) {
  const now = new Date(), day = (d: Date) => shortDate(d, now);
  const person = work.person && <Link href={`/persons/${work.person.id}`}>{fullName(work.person.firstName, work.person.lastName)}</Link>;
  const late = facts.invoicedAt && !facts.paidAt && facts.paymentDue ? Math.max(0, budapestDay(now) - budapestDay(facts.paymentDue)) : 0;
  return (
    <Band label="The job and the next step">
      <BandPart>
        <Who
          step={next || (isFinished(facts) ? <StepLine label={null} what={facts.cancelledAt ? "Cancelled, nothing left to do" : "Finished, nothing left to do"} due={null} /> : (
            <StepLine what={stepOf(facts)} due={dueOf(facts)}>{onChange && <button type="button" className="btn sm" onClick={onChange}>Change</button>}</StepLine>
          ))}
          name={work.company ? <Link href={`/companies/${work.company.id}`}>{work.company.name}</Link> : person || work.title}
          sub={<>{whatIs(work.title, facts.kind)}{work.company && person && <>, {person}</>}{work.company?.city && `, ${work.company.city}`}</>}
        >
          {work.phone && <CallLink phone={work.phone} />}
          {work.email && <a href={`mailto:${work.email}`} className="btn"><Mail aria-hidden />Email</a>}
        </Who>
      </BandPart>
      <BandPart>
        <div className={value.value}>
          <h2 className={value.title}>Price</h2>
          {facts.net == null ? <p className={t.empty}>Not known</p> : isFree(facts) ? <Sum size="m" value="Free" unit={null} /> : <Sum size="m" value={Math.round(facts.net).toLocaleString("en-GB")} />}
        </div>
        {!isFree(facts) && (
          <ul className={`${t.lines} ${value.lines}`} data-phone>
            {facts.paidAt ? <li>Paid {day(facts.paidAt)}</li> : !facts.invoicedAt ? <li>Not invoiced</li> : <li className={late ? t.late : undefined}>{facts.paymentDue ? `Payment due ${day(facts.paymentDue)}${late ? `, ${late} ${late === 1 ? "day" : "days"} late` : ""}` : "Not paid"}</li>}
            {facts.invoicedAt && <li>Invoice {work.invoiceNumber ?? "sent"}</li>}
          </ul>
        )}
      </BandPart>
      <BandPart wide><WorkStages facts={facts} reason={work.cancelReason} /></BandPart>
    </Band>
  );
}
