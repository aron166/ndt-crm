import { X } from "lucide-react";
import { UI } from "@/lib/content/labels";
import s from "./content.module.css";

export interface ToastMessage { text: string; undo?: () => void }

/** What just happened, with its undo for a few seconds. Over the bar of a phone. */
export function Toast({ toast, onDismiss }: { toast: ToastMessage; onDismiss: () => void }) {
  return (
    <div className={s.toast} role="status">
      {toast.text}
      {toast.undo && <button type="button" className="btn sm" onClick={toast.undo}>{UI.undo}</button>}
      <button type="button" className="btn ghost sm icon" onClick={onDismiss} aria-label="Close"><X aria-hidden /></button>
    </div>
  );
}
