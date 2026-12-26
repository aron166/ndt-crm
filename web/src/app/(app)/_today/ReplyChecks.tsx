import Link from "next/link";
import { SectionHead } from "@/components/frame/SectionHead";
import { en } from "@/lib/en";
import { ProposalAnswer } from "../leads/[id]/v2/ProposalAnswer";
import type { ReplyCheck } from "./queries";
import { ReplyDecision } from "./ReplyDecision";
import s from "./reply-checks.module.css";

/** Replies that may not be leads: what the person wrote, and two answers. Not rendered when there are none. */
export function ReplyChecks({ rows, more, allHref }: { rows: ReplyCheck[]; more: number; allHref: string }) {
  if (rows.length === 0) return null;
  return (
    <section className={s.group} aria-labelledby="checks">
      <SectionHead id="checks" title="Replies to check" count={rows.length + more} />
      <ul className={s.list}>
        {rows.map((r) => (
          <li key={r.id} className={s.row}>
            <div className={s.said}>
              <p className={s.who}><Link href={`/leads/${r.id}?from=ma`}>{en(r.name)}</Link>{r.personName && r.personName !== r.name && <span>{r.personName}</span>}{r.proposalId != null && <span>Not wanted. Close it?</span>}</p>
              {r.text ? <blockquote title={r.text}>{r.text}</blockquote> : <p className={s.muted}>The reply text is not available.</p>}
            </div>
            {r.proposalId != null ? <ProposalAnswer id={r.proposalId} name={r.name} /> : <ReplyDecision leadId={r.id} name={r.name} />}
          </li>
        ))}
      </ul>
      {more > 0 && <Link href={allHref} className="btn-text">{more} more</Link>}
    </section>
  );
}
