"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MoreHorizontal, PhoneCall } from "lucide-react";
import { useCan } from "@/components/access/Access";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { formatMinutesEn } from "@/lib/leads/first-contact";
import { leadPhone } from "@/lib/leads/lead-phone";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import { callbackTone, daysSince } from "@/lib/leads/outcomes";
import { isTier } from "@/lib/leads/tier";
import { moneyShort } from "@/lib/money";
import { topicOf } from "@/lib/opportunities/title";
import { telHref } from "@/lib/phone";
import { familyFirst, formatDateTime } from "@/lib/utils";
import { boardParams } from "./view";
import s from "./board.module.css";

export interface Lead {
  id: number;
  status: string | null;
  outcome: string;
  source: string | null;
  sourceApp: string | null;
  channel: string | null;
  subject: string | null;
  serviceInterest: string | null;
  message: string | null;
  estimatedValue: number | null;
  tier: string | null;
  firstContactMin: number | null;
  tierFlag: "due" | "overdue" | null;
  createdAt: string | Date;
  lastContactAt: string | null;
  callbackDueAt: string | null;
  customFields: Record<string, unknown> | null;
  attempts: number;
  nextAction: string | null;
  nextDue: string | null;
  owner?: string | null;
  recallDate: string | null;
  held?: boolean;
  company: { id: number; name: string } | null;
  contact: {
    id: number;
    phone: string | null;
    email: string | null;
    person: { id: number; firstName: string | null; lastName: string | null; phone: string | null } | null;
  } | null;
}

const day = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short" });

export function personNameOf(lead: Lead): string | null {
  const p = lead.contact?.person;
  if (p) return familyFirst(p);
  return (lead.customFields?.contact_name as string | undefined) ?? null;
}

/** One opportunity on the board: who, what is next and when, what it is worth. The rest is one quiet line or in the menu. */
export function LeadCard({ lead, onDragStart, onDragEnd, onDelete, onCall, onLost, dragging }: {
  lead: Lead;
  onDragStart: (id: number) => void;
  onDragEnd: () => void;
  onDelete: (id: number) => void;
  onCall: (id: number) => void;
  onLost: (id: number) => void;
  dragging: boolean;
}) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const href = `/leads/${lead.id}?${boardParams(useSearchParams())}`;
  const person = personNameOf(lead), phone = leadPhone(lead), tel = telHref(phone);
  const name = lead.company?.name ?? person ?? topicOf(lead.serviceInterest ?? lead.subject) ?? "Unnamed lead";
  const days = daysSince(lead.lastContactAt);
  const due = lead.nextDue ? dueLabel(new Date(lead.nextDue), new Date()) : null;
  const lost = lead.outcome === "lost";
  const agreed = !!lead.callbackDueAt && !!lead.nextDue && +new Date(lead.nextDue) === +new Date(lead.callbackDueAt);
  const callback = lead.callbackDueAt && !agreed && !lost ? { at: lead.callbackDueAt, late: callbackTone(lead.callbackDueAt) === "overdue" } : null;
  const step = lead.held ? "Waiting for a check" : en(lead.nextAction) ?? (lost ? null : "No next step");
  const back = lead.recallDate ? `Call back ${day.format(new Date(lead.recallDate))}` : null;
  const backSaid = !!back && !!lead.nextDue && day.format(new Date(lead.nextDue)) === day.format(new Date(lead.recallDate!));
  // The date already says it is late: no second red line for the same call. A paused one waits for its day, it is not late.
  const flag = lead.recallDate || lost ? null : lead.tierFlag === "overdue" ? !due?.late && "First call is late" : lead.tierFlag && "Call within an hour";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const facts = [
    isTier(lead.tier) && `Tier ${lead.tier}`,
    lead.attempts > 0 && `${lead.attempts} of ${MAX_ATTEMPTS} calls`,
    days === null ? "never reached" : days === 0 ? "reached today" : `reached ${days} ${days === 1 ? "day" : "days"} ago`,
    lead.firstContactMin != null && `first contact in ${formatMinutesEn(lead.firstContactMin)}`,
  ].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase());

  return (
    <article draggable onDragStart={() => onDragStart(lead.id)} onDragEnd={onDragEnd} onClick={() => router.push(href)} className={s.card} data-dragging={dragging || undefined}>
      <div className={s.head}>
        <Link href={href} onClick={stop} className={s.name}>{name}</Link>
        <div className={s.acts} onClick={stop}>
          <button type="button" className="btn sm icon ghost" draggable={false} aria-label={`Log a call: ${name}`} title="Log a call" onClick={() => onCall(lead.id)}><PhoneCall aria-hidden /></button>
          <DropdownMenu>
            <DropdownMenuTrigger className="btn sm icon ghost" aria-label={`More: ${name}`} draggable={false}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-44">
              {lead.outcome === "open" && <DropdownMenuItem onClick={() => onLost(lead.id)}>Mark as lost</DropdownMenuItem>}
              {canDelete && lead.outcome === "open" && <DropdownMenuSeparator />}
              {canDelete && <DropdownMenuItem variant="destructive" onClick={() => onDelete(lead.id)}>Delete the lead</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {((lead.company && person) || tel) && (
        <p className={s.who}>
          {lead.company && person && <span>{person}</span>}
          {tel && <a href={tel} onClick={stop} draggable={false} className={s.phone}>{phone}</a>}
        </p>
      )}
      {(step || due || lead.estimatedValue != null) && <div className={s.next}>
        <span className={s.step}>{step}{due && <span className={due.late ? s.late : s.due}>{due.text}{agreed && ", agreed"}</span>}</span>
        {lead.estimatedValue != null && <span className={s.value}>{moneyShort(lead.estimatedValue).replace(" Ft", "")}</span>}
      </div>}
      {(flag || (back && !backSaid) || callback) && (
        <p className={s.flags}>
          {flag && <span className={lead.tierFlag === "overdue" ? s.late : undefined}>{flag}</span>}
          {back && !backSaid && <span>{back}</span>}
          {callback && <span className={callback.late ? s.late : undefined}>Agreed call {formatDateTime(callback.at)}</span>}
        </p>
      )}
      <p className={s.facts}>{facts}<span className={s.owner}>{lead.owner ?? "No owner"}</span></p>
    </article>
  );
}
