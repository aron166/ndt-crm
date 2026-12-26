import Link from "next/link";
import { dotsOf } from "./dots";
import s from "./dot-days.module.css";

export interface DotDay { key: string; label: string; count: number; late?: boolean; href?: string }

/** How much falls on each day, as dots over its name. With `href` a day filters the list; `current` is the one that does. */
export function DotDays({ days, label, current }: { days: DotDay[]; label: string; current?: string | null }) {
  return (
    <ul className={s.days} aria-label={label}>
      {days.map((d) => {
        const { dots, number } = dotsOf(d.count);
        const inside = (
          <>
            <span className={s.dots} aria-hidden>
              {number != null && <b>{number}</b>}
              {Array.from({ length: dots }, (_, i) => <i key={i} />)}
              {dots === 0 && <i data-none />}
            </span>
            {d.label}<span className="sr-only">: {d.count}</span>
          </>
        );
        const props = { className: s.day, "data-late": (d.late && d.count > 0) || undefined };
        return <li key={d.key}>{d.href ? <Link href={d.href} scroll={false} aria-current={d.key === current ? "true" : undefined} {...props}>{inside}</Link> : <span {...props}>{inside}</span>}</li>;
      })}
    </ul>
  );
}
