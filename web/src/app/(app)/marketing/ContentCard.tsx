import Link from "next/link";
import { CATEGORY_LABEL, UI } from "@/lib/content/labels";
import type { InboxRow } from "@/lib/content/queries";
import type { ContentCategory } from "@/lib/content/types";
import { verdictWords, waitingWords } from "@/lib/content/views";
import s from "./board.module.css";
import c from "./content.module.css";

export function ContentCard({ row, picked, onPick, dragging, onDragStart, onDragEnd }: {
  row: InboxRow; picked: boolean; onPick: () => void; dragging: boolean; onDragStart: () => void; onDragEnd: () => void;
}) {
  const reviews = verdictWords(row.verdicts);
  return (
    <article draggable onDragStart={onDragStart} onDragEnd={onDragEnd} className={s.card} data-dragging={dragging || undefined}>
      <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Pick ${row.title}`} />
      <Link href={`/marketing/${row.id}`} className={s.name} draggable={false}>{row.title}</Link>
      <span>{[CATEGORY_LABEL[row.category as ContentCategory] ?? row.category, row.format?.replace(/_/g, " ")].filter(Boolean).join(", ")}</span>
      {row.bouncedByRule && <span className={c.warn}>{UI.bouncedByRule}</span>}
      {row.openChecks > 0 && <span className={c.warn}>{UI.checksOpen(row.openChecks)}</span>}
      {reviews && row.status !== "live" && <span>{reviews}</span>}
      {row.overdue && <span className={c.late}>Waiting {waitingWords(row.waitingSince, new Date())}</span>}
    </article>
  );
}
