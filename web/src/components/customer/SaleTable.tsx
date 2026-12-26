"use client";

import { useState } from "react";
import { Table, type Col } from "@/components/frame/Table";
import { Due } from "@/components/next-step/Due";
import { StageCell } from "@/components/pipeline/StageCell";
import { StageMarks, WorkMarks } from "@/components/sale-line/SaleLine";
import type { Kind } from "@/lib/leads/kinds";
import { shortDate } from "@/lib/short-date";
import type { Place } from "@/lib/work/work";
import s from "./sale-table.module.css";

export interface SaleRow {
  id: number; href: string; title: string;
  /** Who it is with, what they are in it. */
  who: string | null;
  mark: { kind: Kind } | { place: Place };
  stage: string;
  over: boolean;
  /** Open: what is next. Over: nothing. */
  next: string | null; due: Date | null;
  /** The day it ended. */
  ended?: Date | null;
  value: number | null;
}
/** Over ones that show at once; the rest comes on a tap. */
const OVER_SHOWN = 4;

/** The opportunities or the jobs of a customer, one line each, the open ones first. */
export function SaleTable({ label, nameLabel, rows }: { label: string; nameLabel: string; rows: SaleRow[] }) {
  const [all, setAll] = useState(false);
  const [now] = useState(() => new Date());
  const open = rows.filter((r) => !r.over), over = rows.filter((r) => r.over), hidden = all ? 0 : Math.max(0, over.length - OVER_SHOWN);
  const when = (r: SaleRow) => (r.over ? r.ended && <span className={s.muted}>{shortDate(new Date(r.ended), now)}</span> : r.due && <Due at={new Date(r.due)} now={now} />);
  const cols: Col<SaleRow>[] = [
    { key: "stage", label: "Stage", width: 158, phone: "state", cell: (r) => <StageCell marks={"kind" in r.mark ? <StageMarks kind={r.mark.kind} /> : <WorkMarks place={r.mark.place} />} quiet={r.over}>{r.stage}</StageCell> },
    { key: "next", label: "Next step", width: 200, cell: (r) => r.next && <span title={r.next}>{r.next}</span> },
    { key: "due", label: "Due", width: 104, cell: when },
    { key: "value", label: "Value", width: 104, num: true, phone: "value", cell: (r) => (r.value == null ? <span className={s.muted}>no price</span> : r.value === 0 ? "Free" : `${Math.round(r.value).toLocaleString("en-GB")} Ft`) },
  ];
  return (
    <div className={s.table}>
      <Table label={label} nameLabel={nameLabel} head={false} rows={[...open, ...(hidden ? over.slice(0, OVER_SHOWN) : over)]} cols={cols} rowKey={(r) => r.id} name={(r) => r.title} about={(r) => r.who} href={(r) => r.href}
        phone={(r) => <>{when(r)}{r.next ? `${r.due ? ", " : ""}${r.due ? r.next.charAt(0).toLowerCase() + r.next.slice(1) : r.next}` : !r.over && "No next step"}</>} />
      {hidden > 0 && <button type="button" className="btn-text" onClick={() => setAll(true)}>Earlier ({hidden})</button>}
    </div>
  );
}
