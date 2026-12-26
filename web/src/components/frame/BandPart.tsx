import type { ReactNode } from "react";
import s from "./band.module.css";

/** One part of a <Band>. `wide` runs across the bottom of the band (the stage line). */
export function BandPart({ title, note, wide, tight, phone = true, children }: {
  title?: ReactNode;
  /** Muted, at the right end of the title line. */
  note?: ReactNode;
  wide?: boolean;
  /** No inner padding: the part draws to its own edges. */
  tight?: boolean;
  /** False: left out on a phone. */
  phone?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={s.part} data-wide={wide || undefined} data-tight={tight || undefined} data-phone={phone ? undefined : "off"}>
      {(title || note) && <div className={s.head}>{title && <h2 className={s.title}>{title}</h2>}{note && <span className={s.note}>{note}</span>}</div>}
      {children}
    </div>
  );
}
