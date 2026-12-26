import { useState } from "react";

/** Which of the items shown are ticked. One that leaves the list (another page, a filter) is let go: nobody deletes what they cannot see. */
export function usePicked(rows: { id: number }[]) {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const kept = rows.filter((r) => picked.has(r.id));
  if (kept.length < picked.size) setPicked(new Set(kept.map((r) => r.id)));
  const change = (fn: (next: Set<number>) => void) => setPicked((prev) => { const next = new Set(prev); fn(next); return next; });
  return {
    picked,
    clear: () => setPicked(new Set()),
    toggle: (id: number) => change((next) => { if (!next.delete(id)) next.add(id); }),
    /** All of them, or none when all are ticked already. */
    toggleAll: (ids: number[]) => change((next) => { const all = ids.every((id) => next.has(id)); for (const id of ids) if (all) next.delete(id); else next.add(id); }),
  };
}
