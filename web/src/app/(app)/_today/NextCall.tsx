import Link from "next/link";
import { SaleTrack } from "@/components/sale-line/SaleLine";
import { kindOf } from "@/lib/leads/kinds";
import { CallButton } from "../leads/queue/CallButton";
import type { TodayLead } from "./today";
import s from "./today.module.css";

export interface CallItem {
  key: string; lead: TodayLead; href: string; step: string | null; due: { text: string; late: boolean } | null; stage: string | null;
}

const who = (l: TodayLead) => [l.personName !== l.name ? l.personName : null, l.town].filter(Boolean).join(", ");

/** The one thing to do now, as large as the screen allows. The key remounts it, so the next one slides in. */
export function NextCall({ item }: { item: CallItem }) {
  const { lead, href, due, step, stage } = item;
  return (
    <article key={item.key} data-ink className={s.next} aria-label="Következő hívás"> {/* PROPOSAL copy */}
      <p className={s.nextDue}>
        {due && <strong data-late={due.late || undefined}>{due.text}</strong>}
        {step && <span>{step}</span>}
      </p>
      <div className={s.nextWho}>
        <h2 className={s.nextName}><Link href={href}>{lead.name}</Link></h2>
        {who(lead) && <p className={s.nextSub}>{who(lead)}</p>}
      </div>
      {/* PROPOSAL copy */}
      <p className={s.nextAsked}>{lead.asked ? `„${lead.asked}”` : href.startsWith("/leads/") ? "Nem írt üzenetet." : null}</p>
      {stage && <SaleTrack kind={kindOf({ status: lead.status })} />}
      <div className={s.nextCall}>
        <CallButton id={lead.id} name={lead.name} phone={lead.phone} primary={false} href={href} />
        <span className={s.nextNumber}>{lead.phone ?? "Nincs telefonszám"}</span>
      </div>
    </article>
  );
}

/** Everybody after that: one line each, the whole row opens the lead. */
export function CallLine({ item }: { item: CallItem }) {
  const { lead, href, due, step } = item;
  return (
    <li className={s.line}>
      <Link href={href} className={s.lineBody}>
        <span className={s.lineName}>{lead.name}</span>
        <span className={s.lineSub}>
          {due && <strong className={due.late ? s.late : undefined}>{due.text}</strong>}
          {step && <span>{step}</span>}
        </span>
      </Link>
      <CallButton id={lead.id} name={lead.name} phone={lead.phone} primary={false} href={href} />
    </li>
  );
}
