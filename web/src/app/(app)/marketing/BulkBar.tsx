"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, Trash2, X } from "lucide-react";
import { UI } from "@/lib/content/labels";
import k from "@/components/astryx/page.module.css";
import { archiveContentBulk, checkContentDeletable, deleteContent, restoreContentBulk } from "@/app/actions/content";
import { useCan } from "@/components/access/Access";

const UNDO_MS = 5000;

interface Toast {
  text: string;
  undo?: () => void;
}

/** Bottom-centre on desktop, above the fixed bottom nav on phones. Never emoji. */
function ToastView({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  return (
    <div
      className={k.card}
      style={{
        position: "fixed", left: "50%", transform: "translateX(-50%)",
        bottom: "calc(16px + var(--bottom-nav-h, 0px) + var(--safe-bottom, 0px))",
        zIndex: 60, flexDirection: "row", alignItems: "center", gap: 12,
        padding: "10px 14px", boxShadow: "var(--ui-shadow-overlay)",
        maxWidth: "calc(100vw - 32px)",
      }}
    >
      <span style={{ fontSize: 14, color: "var(--ui-text)" }}>{toast.text}</span>
      {toast.undo && (
        <button
          onClick={toast.undo}
          className={k.btn}
        >
          {UI.undo}
        </button>
      )}
      <button
        onClick={onDismiss}
        aria-label={UI.cancel}
        className={`${k.btn} ${k.btnIcon}`}
        style={{ border: "none", background: "transparent" }}
      >
        <X style={{ width: 16, height: 16 }} />
      </button>
    </div>
  );
}

export function BulkBar({
  selectedIds, onClear, onDone,
}: {
  selectedIds: number[];
  onClear: () => void;
  /** Called after a bulk action actually changed data, so the caller can clear selection + refresh. */
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const canDelete = useCan("records.delete");
  const [toast, setToast] = useState<Toast | null>(null);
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
    const res = await archiveContentBulk(selectedIds);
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
    const checks = await checkContentDeletable(selectedIds);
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
      {toast && <ToastView toast={toast} onDismiss={() => { clearTimer(); setToast(null); }} />}
      {selectedIds.length > 0 && (
        <div
          className={k.card}
          style={{
            position: "sticky", bottom: 0, zIndex: 40,
            marginTop: 16, flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap",
            padding: "10px 16px",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 500, color: "var(--ui-text)" }}>{UI.selectedCount(selectedIds.length)}</span>
          <button onClick={onClear} className={k.btn}>
            <X style={{ width: 14, height: 14 }} />
            {UI.clearSelection}
          </button>
          <div className="flex items-center gap-2" style={{ marginLeft: "auto" }}>
            <button onClick={handleArchive} disabled={busy} className={k.btn}>
              <Archive style={{ width: 14, height: 14 }} />
              {UI.archiveSelected}
            </button>
            {canDelete && <button
              onClick={handleDelete} disabled={busy} className={k.btn}
              style={{ color: "var(--ui-danger-text)" }}
            >
              <Trash2 style={{ width: 14, height: 14 }} />
              {UI.deleteSelected}
            </button>}
          </div>
        </div>
      )}
    </>
  );
}
