import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import s from "./papers.module.css";

export interface Paper {
  key: string;
  href: string;
  title: string;
  /** Its number, muted beside the title. */
  number?: string | null;
  status?: string | null;
  date?: string | null;
  sum?: string | null;
  /** The word of the link; "PDF". */
  open?: string;
  /** What else can be done with it, before the link; it may open a line under the row. */
  more?: ReactNode;
}

/** One line per paper, to open again: offers, order confirmations, signed sheets, photos. */
export function Papers({ rows }: { rows: Paper[] }) {
  return (
    <ul className={s.list}>
      {rows.map((p) => (
        <li key={p.key} className={s.row}>
          <FileText className={s.icon} size={16} strokeWidth={1.8} aria-hidden />
          <span className={s.title}>{p.title}{p.number && <span className={s.number}> {p.number}</span>}</span>
          <span className={s.facts}>
            {p.status && <span>{p.status}</span>}
            {p.date && <span>{p.date}</span>}
          </span>
          <span className={s.sum}>{p.sum}</span>
          <span className={s.do}>{p.more}<a href={p.href} target="_blank" rel="noreferrer" className="btn-text" aria-label={`${p.open ?? "PDF"}: ${[p.title, p.number].filter(Boolean).join(" ")}`}>{p.open ?? "PDF"}</a></span>
        </li>
      ))}
    </ul>
  );
}
