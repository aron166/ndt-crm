import Link from "next/link";
import type { ReplyCheck } from "./queries";
import { ProposalAnswer } from "../leads/[id]/v2/ProposalAnswer";
import { ReplyDecision } from "./ReplyDecision";
import s from "./today.module.css";
import { en } from "@/lib/en";

/** Replies that may not be leads: what the person wrote, and two answers. Not rendered when there are none.*/
export function ReplyChecks({ rows, more }: { rows: ReplyCheck[]; more: number }) {
  if (rows.length === 0) return null;
  return (
    <section className={s.section} aria-labelledby="ma-check">
      <h2 id="ma-check" className={s.h2}>Replies to check<span className={s.count}>{rows.length + more}</span></h2>
      <p className={s.muted}>They replied to our email, but may not be interested.</p>
      <ul className={s.list}>
        {rows.map((r) => (
          <li key={r.id} className={s.check}>
            <Link href={`/leads/${r.id}?from=ma`} className={s.body}>
              <span className={s.name}>{en(r.name)}</span>
              {r.personName && r.personName !== r.name && <span className={s.muted}>{r.personName}</span>}
            </Link>
            {r.text ? <blockquote className={s.reply}>{r.text}</blockquote> : <p className={s.muted}>The reply text is not available.</p>}
            {r.proposalId != null
              ? <><p>Not wanted. Close it?</p><ProposalAnswer id={r.proposalId} name={r.name} /></>
              : <ReplyDecision leadId={r.id} name={r.name} />}
          </li>
        ))}
      </ul>
      {more > 0 && <Link href="/?checks=all#ma-check" className={s.link}>{more} more {more === 1 ? "reply" : "replies"}</Link>}
    </section>
  );
}
