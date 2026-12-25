import Link from "next/link";
import type { WeekDay } from "./week";
import s from "./pipeline.module.css";

const MAX_DOTS = 5;

/** The next steps of the coming days as dots, the late ones in front. Opens what is due. */
export function Week({ days, href }: { days: WeekDay[]; href: string }) {
  const late = days[0].count, today = days[1].count;
  return (
    <Link href={href} scroll={false} className={s.week} aria-label={`Next steps: ${late} late, ${today} more today`}>
      <span className={s.weekHead}>
        <span className={s.label}>Next steps</span>
        <span className={s.weekN}>{late || today}<small>{late ? "late" : "today"}</small></span>
      </span>
      <span className={s.days} aria-hidden>
        {days.map((d) => (
          <span key={d.key} className={s.day} data-late={(d.late && d.count > 0) || undefined}>
            <span className={s.dots}>
              {d.count > MAX_DOTS && <b>{d.count}</b>}
              {Array.from({ length: Math.min(d.count, d.count > MAX_DOTS ? MAX_DOTS - 1 : MAX_DOTS) }, (_, i) => <i key={i} />)}
              {d.count === 0 && <i data-none />}
            </span>
            {d.label}
          </span>
        ))}
      </span>
    </Link>
  );
}
