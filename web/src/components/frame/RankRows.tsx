import type { ReactNode } from "react";
import Link from "next/link";
import s from "./rank-rows.module.css";

export interface RankRow {
  key: string | number; href: string; name: string;
  /** 0 to 1: how much of its line is full. */
  share: number;
  /** Rust, for what is past its date. */
  late?: boolean;
  /** Between the line and the end. */
  mid: ReactNode;
  /** The figure at the end. */
  end: string;
}

/** The first few of a list in a <Band>, a thin line each: solid is what it has, dotted the rest. `axis` names both ends of the line. */
export function RankRows({ rows, tone = "offer", axis }: { rows: RankRow[]; tone?: "offer" | "accepted"; axis?: [string, string] }) {
  return (
    <>
      <ol className={s.list} data-tone={tone}>
        {rows.map((r) => (
          <li key={r.key}>
            <Link href={r.href} className={s.row} data-late={r.late || undefined}>
              <span className={s.name}>{r.name}</span>
              <span className={s.line} aria-hidden><i style={{ width: `${Math.min(1, Math.max(0.02, r.share)) * 100}%` }} /></span>
              <span className={s.mid}>{r.mid}</span>
              <span className={s.end}>{r.end}</span>
            </Link>
          </li>
        ))}
      </ol>
      {axis && <p className={s.axis} aria-hidden><span>{axis[0]}</span><span>{axis[1]}</span></p>}
    </>
  );
}
