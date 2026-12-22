import Link from "next/link";
import { CallButton } from "../leads/queue/CallButton";
import type { TodayLead } from "./today";
import s from "./today.module.css";

/** One person to call: who, what they asked, what is due, one button. */
export function CallRow({ lead, due, step, primary, href = `/leads/${lead.id}?from=ma` }: {
  lead: TodayLead; href?: string; due: { text: string; late: boolean } | null; step: string | null; primary: boolean;
}) {
  const sub = [lead.personName !== lead.name ? lead.personName : null, lead.town].filter(Boolean).join(", ");
  return (
    <li className={s.row}>
      <Link href={href} className={s.body}>
        <span className={s.name}>{lead.name}</span>
        {sub && <span className={s.muted}>{sub}</span>}
        {/* PROPOSAL copy */}
        {lead.asked ? <span className={s.asked}>„{lead.asked}”</span> : href.startsWith("/leads/") && <span className={s.muted}>Nem írt üzenetet.</span>}
        <span className={s.due}>
          {due && <strong className={due.late ? s.late : undefined}>{due.text}</strong>}
          {step && <span>{step}</span>}
        </span>
      </Link>
      <div className={s.call}>
        <CallButton id={lead.id} name={lead.name} phone={lead.phone} primary={primary} href={href} />
        {/* PROPOSAL copy */}
        <span className={s.number}>{lead.phone ?? "Nincs telefonszám"}</span>
      </div>
    </li>
  );
}
