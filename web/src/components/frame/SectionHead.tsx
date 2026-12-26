import type { ReactNode } from "react";
import Link from "next/link";
import s from "./section.module.css";

export interface SectionHeadProps {
  title: ReactNode;
  /** Muted behind the title: a count, or a few words. */
  count?: ReactNode;
  /** The one text link at the right end. */
  link?: { href: string; label: string };
  /** A small button in its place ("Add"). Use className="btn-text". */
  action?: ReactNode;
  /** To name the section: aria-labelledby. */
  id?: string;
  level?: 2 | 3;
}

/** The head of a part of a sheet, 34 high. */
export function SectionHead({ title, count, link, action, id, level = 2 }: SectionHeadProps) {
  const H = `h${level}` as const;
  return (
    <div className={s.head}>
      <H id={id} className={s.title}>{title}</H>
      {count != null && count !== "" && <span className={s.count}>{count}</span>}
      {link && <Link href={link.href} className={`btn-text ${s.end}`}>{link.label}</Link>}
      {action && <span className={s.end}>{action}</span>}
    </div>
  );
}
