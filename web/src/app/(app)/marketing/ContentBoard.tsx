"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import f from "@/components/frame/form.module.css";
import { UI } from "@/lib/content/labels";
import type { InboxRow } from "@/lib/content/queries";
import { inColumns, type ColumnKey } from "@/lib/content/views";
import { BulkBar } from "./BulkBar";
import { ContentCard } from "./ContentCard";
import { usePicked } from "./use-picked";
import s from "./board.module.css";

/** Content by where it stands. A card can only be dragged to "Needs changes": the review page then asks for the reason. */
export function ContentBoard({ rows }: { rows: InboxRow[] }) {
  const router = useRouter();
  const { picked, clear, toggle, toggleAll } = usePicked(rows);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<ColumnKey | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const done = () => { setDragged(null); setOver(null); };

  function drop(key: ColumnKey) {
    const id = dragged;
    done();
    if (id == null) return;
    if (key === "changes") return router.push(`/marketing/${id}?verdict=changes`);
    setNote(UI.dragNotAllowed);
    setTimeout(() => setNote(null), 3000);
  }

  return (
    <>
      {note && <p className={f.note} role="status">{note}</p>}
      <div className={s.board}>
        {inColumns(rows).map((c) => (
          <section key={c.key} className={s.col} aria-label={c.label} data-hover={(over === c.key && c.key === "changes") || undefined}
            onDragOver={(e) => { if (dragged != null) { e.preventDefault(); setOver(c.key); } }} onDragLeave={() => setOver((p) => (p === c.key ? null : p))} onDrop={() => drop(c.key)}>
            <div className={s.colHead} data-kind={c.key}>
              <h2>{c.label}</h2>{c.rows.length}
              {c.rows.length > 1 && <button type="button" className="btn-text" onClick={() => toggleAll(c.rows.map((r) => r.id))}>Select all</button>}
            </div>
            <div className={s.cards}>
              {c.rows.length === 0 && <p className={s.none}>{UI.emptyColumn}</p>}
              {c.rows.map((r) => <ContentCard key={r.id} row={r} picked={picked.has(r.id)} onPick={() => toggle(r.id)} dragging={dragged === r.id} onDragStart={() => setDragged(r.id)} onDragEnd={done} />)}
            </div>
          </section>
        ))}
      </div>
      <BulkBar ids={[...picked]} onClear={clear} onDone={() => { clear(); router.refresh(); }} />
    </>
  );
}
