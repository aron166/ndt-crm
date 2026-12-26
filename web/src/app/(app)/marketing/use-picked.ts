import { useState } from "react";

/** Which items are ticked. */
export function usePicked() {
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const change = (fn: (next: Set<number>) => void) => setPicked((prev) => { const next = new Set(prev); fn(next); return next; });
  return {
    picked,
    clear: () => setPicked(new Set()),
    toggle: (id: number) => change((next) => { if (!next.delete(id)) next.add(id); }),
    /** All of them, or none when all are ticked already. */
    toggleAll: (ids: number[]) => change((next) => { const all = ids.every((id) => next.has(id)); for (const id of ids) if (all) next.delete(id); else next.add(id); }),
  };
}
