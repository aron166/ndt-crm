import Link from "next/link";
import { WorkTrack } from "@/components/sale-line/SaleLine";
import { dueLabel } from "@/lib/due";
import { money } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import type { WorkRow } from "@/lib/work/read";
import { whatIs } from "@/lib/work/work";
import s from "@/components/opportunities/opportunities.module.css";

/** One line per job: whose, how far, what next, how much. The same line on every page that shows jobs. */
export function JobList({ rows, now, hideCustomer }: { rows: WorkRow[]; now: Date; /** On the customer's own page. */ hideCustomer?: boolean }) {
  return (
    <ul className={s.list}>
      {rows.map((w) => {
        const due = w.due ? dueLabel(w.due, now) : null;
        const what = whatIs(w.title, w.kind);
        return (
          <li key={w.id}>
            <Link href={`/work/${w.id}`} className={s.row}>
              <span className={s.what}><span className={s.title}>{hideCustomer ? what : w.customer}</span><span className={s.sub}>{hideCustomer ? w.person : what}</span></span>
              <span className={s.stage}><WorkTrack place={w.place} label={w.label} /></span>
              <span className={s.next}>{w.finished ? w.endedAt && <span className={s.sub}>{formatDate(w.endedAt)}</span> : <><span>{w.step}</span>{due && <span className={due.late ? s.late : s.sub}>{due.text}</span>}</>}</span>
              <span className={s.value}>{w.net != null && (w.net === 0 ? "Free" : money(w.net))}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The jobs of a company, a person or an opportunity. Nothing is shown before the first one. */
export function Jobs({ rows, title = "Jobs" }: { rows: WorkRow[]; title?: string }) {
  if (rows.length === 0) return null;
  const now = new Date();
  const open = rows.filter((w) => !w.finished), over = rows.filter((w) => w.finished);
  return (
    <section className={s.card} aria-labelledby="jobs">
      <div className={s.head}><h2 id="jobs" className={s.h2}>{title}{open.length > 0 && <span className={s.count}>{open.length} open</span>}</h2></div>
      {open.length > 0 && <JobList rows={open} now={now} hideCustomer />}
      {over.length > 0 && <details className={s.before} open={open.length === 0}><summary>Finished: {over.length}</summary><JobList rows={over} now={now} hideCustomer /></details>}
    </section>
  );
}
