"use client";

import { useEffect, useRef, useState } from "react";
import { archiveContentBulk, checkContentDeletable, deleteContent, restoreContentBulk } from "@/app/actions/content";
import { useCan } from "@/components/access/Access";
import { UI } from "@/lib/content/labels";
import { Toast, type ToastMessage } from "./Toast";
import s from "./content.module.css";

const UNDO_MS = 5000;

/** Archive or delete the ticked items, with an undo. */
export function BulkBar({
  ids, onAll, onClear, onDone,
}: {
  ids: number[];
  /** Ticks every item of the list. */
  onAll?: () => void;
  onClear: () => void;
  /** Called after a bulk action actually changed data, so the caller can clear selection + refresh. */
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const canDelete = useCan("records.delete");
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /**
   * The delete that is waiting out its undo window. One at a time: a second
   * action cancels the first, so an Undo can never leave an older timer armed
   * (Vanda, #103 finding 3).
   */
  const pendingDelete = useRef<{ cancelled: boolean } | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function clearTimer() {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (pendingDelete.current) { pendingDelete.current.cancelled = true; pendingDelete.current = null; }
  }

  async function handleArchive() {
    clearTimer(); // never leave an earlier pending delete armed
    setBusy(true);
    const res = await archiveContentBulk(ids);
    setBusy(false);
    if (!res.ok) { setToast({ text: res.error }); return; }
    onDone();
    setToast({
      text: UI.archivedToast(res.archived.length),
      undo: async () => {
        clearTimer();
        setToast(null);
        const restored = await restoreContentBulk(res.archived);
        if (restored.ok) setToast({ text: UI.restoredToast(restored.restored.length) });
        onDone();
      },
    });
    timer.current = setTimeout(() => setToast(null), UNDO_MS);
  }

  async function handleDelete() {
    clearTimer(); // never leave an earlier pending delete armed
    setBusy(true);
    const checks = await checkContentDeletable(ids);
    const deletable = checks.filter((c) => c.deletable).map((c) => c.itemId);
    const blocked = checks.filter((c) => !c.deletable);
    setBusy(false);
    if (deletable.length === 0) {
      setToast({ text: UI.deleteBlocked });
      return;
    }
    if (blocked.length > 0) {
      window.alert(`${UI.deleteBlocked} (${blocked.length})`);
    }
    if (!window.confirm(UI.deleteConfirm(deletable.length))) return;

    const token = { cancelled: false };
    pendingDelete.current = token;
    setToast({
      text: UI.deleteConfirm(deletable.length),
      undo: () => { clearTimer(); setToast(null); },
    });
    timer.current = setTimeout(async () => {
      if (token.cancelled) return;
      pendingDelete.current = null;
      const res = await deleteContent(deletable);
      if (!res.ok) { setToast({ text: res.error }); return; }
      onDone();
      if (res.refused.length > 0) {
        setToast({ text: `${UI.deletedToast(res.deleted.length)}: ${res.refused.map((r) => r.reason).join(", ")}` });
      } else {
        setToast({ text: UI.deletedToast(res.deleted.length) });
      }
    }, UNDO_MS);
  }

  return (
    <>
      {toast && <Toast toast={toast} onDismiss={() => { clearTimer(); setToast(null); }} />}
      {ids.length > 0 && (
        <div className={s.bulk} role="group" aria-label="Picked items">
          <span>{UI.selectedCount(ids.length)}</span>
          {onAll && <button type="button" className="btn-text" onClick={onAll}>{UI.selectAll}</button>}
          <button type="button" className="btn-text" onClick={onClear}>{UI.clearSelection}</button>
          <span className={s.end}>
            <button type="button" className="btn" disabled={busy} onClick={handleArchive}>{UI.archiveSelected}</button>
            {canDelete && <button type="button" className="btn ghost" disabled={busy} onClick={handleDelete}>{UI.deleteSelected}</button>}
          </span>
        </div>
      )}
    </>
  );
}
