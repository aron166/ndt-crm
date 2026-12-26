import type { ReactNode } from "react";
import { Table, type Col } from "@/components/frame/Table";
import { StageCell } from "@/components/pipeline/StageCell";
import { WorkMarks } from "@/components/sale-line/SaleLine";
import { dueLabel } from "@/lib/due";
import { formatDate } from "@/lib/utils";
import type { WorkRow } from "@/lib/work/read";
import { WORK_KIND_LABEL } from "@/lib/work/work";
import { jobTopic } from "./list";
import s from "./job-table.module.css";

function When({ w, now }: { w: WorkRow; now: Date }) {
  if (w.finished) return w.endedAt && <span className={s.muted}>{formatDate(w.endedAt)}</span>;
  if (!w.due) return null;
  const due = dueLabel(w.due, now);
  return <span className={due.late ? s.late : s.muted}>{due.text.replace(/^today (.+, late)$/, "$1")}</span>;
}

/** "Out with the customer" and "Booked, already paid" in the width of a column; the whole words are in the title. */
const shortLabel = (label: string) => label.replace(" with the customer", "").replace(", already ", ", ");

/** Jobs, one line each: whose, how far, what next and when, how much. */
export function JobTable({ rows, now, over, empty }: { rows: WorkRow[]; now: Date; /** Only finished ones: they have an end, no next step. */ over?: boolean; empty: ReactNode }) {
  const cols: Col<WorkRow>[] = [
    { key: "stage", label: "Stage", width: over ? 160 : 196, phone: "state", cell: (w) => <StageCell marks={<WorkMarks place={w.place} />} quiet={w.place === "cancelled"}><span title={w.label}>{shortLabel(w.label)}</span></StageCell> },
    ...(over ? [] : [{ key: "next", label: "Next step", width: 196, cell: (w: WorkRow) => w.step && <span title={w.step}>{w.step}</span> }]),
    { key: "due", label: over ? "Finished" : "Due", width: 118, cell: (w) => <When w={w} now={now} /> },
    { key: "owner", label: "Owner", width: 92, drop: 2, cell: (w) => (w.owner ? <span className={s.muted}>{w.owner}</span> : "No owner") },
    { key: "value", label: "Value, Ft", width: 98, num: true, phone: "value", cell: (w) => (w.net == null ? <span className={s.muted}>no price</span> : w.net === 0 ? "free" : Math.round(w.net).toLocaleString("en-GB")) },
  ];
  return (
    <Table
      label="Jobs" rows={rows} cols={cols} rowKey={(w) => w.id} nameLabel="Customer" name={(w) => w.customer} about={(w) => jobTopic(w) ?? WORK_KIND_LABEL[w.kind]} href={(w) => `/work/${w.id}`}
      phone={(w) => <><When w={w} now={now} />{w.step && `, ${w.step.charAt(0).toLowerCase()}${w.step.slice(1)}`}</>} empty={empty}
    />
  );
}
