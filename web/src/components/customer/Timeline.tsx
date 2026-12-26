"use client";

import { useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { TimelineRow } from "./TimelineRow";
import t from "./record.module.css";
import s from "./timeline.module.css";

export interface TimelineEntry {
  id: string;
  icon: LucideIcon;
  title: ReactNode;
  /** Who did it. */
  by?: ReactNode;
  at: string | Date;
  body?: string | null;
  /** Behind the title: "auto", a link to correct it. */
  extra?: ReactNode;
}
const SHOWN = 8;

/** Everything that happened, the newest first: what, who and when on one line, the words under it. */
export function Timeline({ items, empty = "Nothing yet." }: { items: TimelineEntry[]; empty?: ReactNode }) {
  const [all, setAll] = useState(false);
  const [now] = useState(() => new Date());
  if (items.length === 0) return <p className={t.muted}>{empty}</p>;
  return (
    <>
      <ol className={s.list}>{(all ? items : items.slice(0, SHOWN)).map((x) => <TimelineRow key={x.id} item={x} now={now} />)}</ol>
      {!all && items.length > SHOWN && <button type="button" className={`btn-text ${s.more}`} onClick={() => setAll(true)}>Earlier ({items.length - SHOWN})</button>}
    </>
  );
}
