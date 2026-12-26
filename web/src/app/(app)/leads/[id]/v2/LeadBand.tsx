import Link from "next/link";
import { CalendarClock, Mail, NotebookPen, UserPlus } from "lucide-react";
import { CallLink } from "@/components/customer/CallLink";
import { StepLine } from "@/components/customer/StepLine";
import { Who } from "@/components/customer/Who";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { SaleStages } from "@/components/sale-line/SaleStages";
import { en } from "@/lib/en";
import type { Kind } from "@/lib/leads/kinds";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import { LeadValue } from "./LeadValue";
import type { Lead } from "./lead-types";

/** The first answer of the page: what is next and when, who it is, how to reach them, what it is worth, how far it is. */
export function LeadBand(p: {
  lead: Lead;
  name: string;
  /** Beside a list: the page has its own h1. */
  inPane: boolean;
  contact: { name: string; href: string | null } | null;
  phone: string | null; email: string | null;
  kind: Kind;
  /** Why it is lost, or until when it is paused. */
  note: string | null;
  /** The offer in their hand or on its way; else the estimate is the value. */
  offered: number | null;
  agreed: number | null;
  source: string; owner: string | null; asked: string | Date;
  /** It ended: reaching them only dials and writes. */
  closed: boolean;
  /** Something already waits for a word here (a reply to check, what is next with a lost one). */
  step: React.ReactNode;
  targets: { kind: Kind; onPick: () => void }[];
  onDone?: () => void;
  onCall: (mode: "call" | "log") => void;
  onSchedule: () => void; onEmail: () => void; onContact: () => void; onValue: () => void;
}) {
  const { lead, contact } = p, company = lead.company;
  // The counter means something only while we are still trying to reach them.
  const chasing = (lead.status === "new" || lead.status === "contacting") && lead.attempts > 0;
  const sub = [
    contact && contact.name !== p.name ? (contact.href ? <Link key="p" href={contact.href}>{contact.name}</Link> : contact.name) : null, lead.contact?.role, company?.city,
  ].filter(Boolean);
  return (
    <Band label="The opportunity and the next step">
      <BandPart>
        <Who
          level={p.inPane ? 2 : 1}
          step={p.step ?? (!p.closed && (
            <StepLine what={en(lead.nextAction)} due={lead.nextDue} more={[p.note, chasing ? `attempt ${lead.attempts} of ${MAX_ATTEMPTS}` : null].filter(Boolean).join(", ")}>
              {p.onDone && lead.nextAction && <button type="button" className="btn sm" onClick={p.onDone}>Done</button>}
              <button type="button" className="btn sm" onClick={p.onSchedule}>{lead.nextAction ? "Change" : "Set"}</button>
            </StepLine>
          ))}
          name={company ? <Link href={`/companies/${company.id}`}>{p.name}</Link> : p.name}
          sub={sub.length > 0 && sub.map((x, i) => <span key={i}>{i > 0 && ", "}{x}</span>)}
        >
          {p.phone ? <CallLink phone={p.phone} onCall={p.closed ? undefined : () => p.onCall("call")} /> : !p.closed && !p.email && <button type="button" className="btn primary" onClick={p.onContact}><UserPlus aria-hidden />Add a phone number</button>}
          {!p.closed && <button type="button" className="btn" onClick={() => p.onCall("log")}><NotebookPen aria-hidden />Log a call</button>}
          {!p.closed && lead.status !== "lost" && <button type="button" className="btn" onClick={p.onSchedule}><CalendarClock aria-hidden />Schedule</button>}
          {p.email && <button type="button" className="btn" onClick={p.onEmail}><Mail aria-hidden />Email</button>}
        </Who>
      </BandPart>
      <LeadValue estimate={lead.estimatedValue} offered={p.offered} agreed={p.agreed} source={p.source} campaign={lead.campaign} owner={p.owner} asked={p.asked} onSet={p.closed ? undefined : p.onValue} />
      <BandPart wide><SaleStages kind={p.kind} ended={p.kind === "lost" ? p.note : null} targets={p.targets} /></BandPart>
    </Band>
  );
}
