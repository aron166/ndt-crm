import Link from "next/link";
import { SaleTrack } from "@/components/sale-line/SaleLine";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import { JOB_LABEL } from "@/lib/leads/kinds";
import { money } from "@/lib/money";
import type { OpportunityRow } from "@/lib/opportunities/list";
import { PERSON_ROLE_LABEL } from "@/lib/opportunities/roles";
import { formatDate } from "@/lib/utils";
import s from "./opportunities.module.css";

/** Everything open with this company or person, and what came before. The page's own button opens a new one. */
export function Opportunities({ rows, of, action }: { rows: OpportunityRow[]; of: "company" | "person"; action?: React.ReactNode }) {
  const now = new Date();
  const open = rows.filter((r) => !r.closed), closed = rows.filter((r) => r.closed);
  const line = (r: OpportunityRow) => {
    const due = r.nextDue ? dueLabel(r.nextDue, now) : null;
    const who = of === "company" ? r.mainContact : [r.company, ...r.roles.map((x) => PERSON_ROLE_LABEL[x])].filter(Boolean).join(", ");
    return (
      <li key={r.id}>
        <Link href={`/leads/${r.id}`} className={s.row}>
          <span className={s.what}><span className={s.title}>{r.title}</span>{who && <span className={s.sub}>{who}</span>}</span>
          <span className={s.stage}><SaleTrack kind={r.kind} />{r.pausedUntil ? <span className={s.sub}>Paused until {formatDate(r.pausedUntil)}</span> : r.job && <span className={s.sub}>{JOB_LABEL[r.job]}</span>}</span>
          <span className={s.next}>{!r.closed && <><span>{en(r.nextAction) ?? "No next step"}</span>{due && <span className={due.late ? s.late : s.sub}>{due.text}</span>}</>}</span>
          <span className={s.value}>{r.value != null && money(r.value)}</span>
        </Link>
      </li>
    );
  };
  return (
    <section className={s.card} aria-labelledby="opportunities">
      <div className={s.head}><h2 id="opportunities" className={s.h2}>Opportunities{open.length > 0 && <span className={s.count}>{open.length} open</span>}</h2>{action}</div>
      {open.length > 0 ? <ul className={s.list}>{open.map(line)}</ul> : <p className={s.sub}>Nothing open. A new piece of work starts here.</p>}
      {closed.length > 0 && <details className={s.before}><summary>Closed before: {closed.length}</summary><ul className={s.list}>{closed.map(line)}</ul></details>}
    </section>
  );
}
