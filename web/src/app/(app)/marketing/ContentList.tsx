"use client";

import { useRouter } from "next/navigation";
import { SectionHead } from "@/components/frame/SectionHead";
import { Table, type Col } from "@/components/frame/Table";
import { CATEGORY_LABEL } from "@/lib/content/labels";
import type { InboxRow } from "@/lib/content/queries";
import type { ContentCategory } from "@/lib/content/types";
import { inColumns, verdictWords, waitingWords, type ColumnKey } from "@/lib/content/views";
import { STATUS_LABELS, type ContentStatus } from "@/lib/marketing/types";
import { BulkBar } from "./BulkBar";
import { usePicked } from "./use-picked";
import s from "./content.module.css";

const ORDER: ColumnKey[] = ["in_review", "changes", "ai_working", "draft", "live"];
const typeOf = (r: InboxRow) => CATEGORY_LABEL[r.category as ContentCategory] ?? r.category;

/** Content as rows: one table of what waits for me, or everything in groups by where it stands. */
export function ContentList({ rows, grouped, empty }: { rows: InboxRow[]; grouped: boolean; empty: string }) {
  const router = useRouter(), now = new Date();
  const { picked, clear, toggle, toggleAll } = usePicked(rows);
  const waiting = (r: InboxRow) => r.status !== "live" && <span className={r.overdue ? s.late : undefined}>{waitingWords(r.waitingSince, now)}</span>;
  const cols: Col<InboxRow>[] = [
    { key: "campaign", label: "Campaign", width: 190, drop: 1, cell: (r) => <span title={r.campaign?.name}>{r.campaign?.name}</span> },
    ...(rows.some((r) => r.verdicts.length > 0) ? [{ key: "reviews", label: "Reviews", width: 230, drop: 2, cell: (r) => { const w = verdictWords(r.verdicts); return <span title={w}>{w}</span>; } } satisfies Col<InboxRow>] : []),
    { key: "questions", label: "Questions", width: 100, num: true, drop: 3, cell: (r) => (r.openChecks > 0 ? <span className={s.warn}>{r.openChecks} open</span> : "") },
    ...(rows.some((r) => r.selfScore !== null) ? [{ key: "sure", label: "AI is sure", width: 100, num: true, wide: true, cell: (r) => (r.selfScore !== null ? `${Math.round(r.selfScore * 100)} %` : "") } satisfies Col<InboxRow>] : []),
    { key: "version", label: "Version", width: 80, num: true, drop: 3, cell: (r) => r.versionNumber },
    ...(grouped ? [] : [{ key: "status", label: "Status", width: 170, drop: 3, cell: (r) => (r.bouncedByRule ? "Sent back by a rule" : STATUS_LABELS[r.status as ContentStatus] ?? r.status) } satisfies Col<InboxRow>]),
    { key: "waiting", label: "Waiting", width: 90, num: true, phone: "state", cell: waiting },
  ];
  const table = (label: string, list: InboxRow[], head: boolean) => (
    <Table label={label} rows={list} cols={cols} head={head} rowKey={(r) => r.id} nameLabel="Content" name={(r) => r.title} about={typeOf} href={(r) => `/marketing/${r.id}`} empty={empty}
      leadLabel="Pick" lead={(r) => <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Pick ${r.title}`} />} />
  );
  const groups = grouped ? ORDER.map((key) => inColumns(rows).find((c) => c.key === key)!).filter((c) => c.rows.length > 0) : [];
  return (
    <>
      {groups.length === 0 ? table("Content", rows, true) : groups.map((c, i) => (
        <section key={c.key} aria-label={c.label}>
          <div className={s.group}><SectionHead title={c.label} count={c.rows.length} action={c.rows.length > 1 && <button type="button" className="btn-text" onClick={() => toggleAll(c.rows.map((r) => r.id))}>Select all</button>} /></div>
          {table(c.label, c.rows, i === 0)}
        </section>
      ))}
      <BulkBar ids={[...picked]} onAll={grouped ? undefined : () => toggleAll(rows.map((r) => r.id))} onClear={clear} onDone={() => { clear(); router.refresh(); }} />
    </>
  );
}
