import type { ReactNode } from "react";
import f from "./form.module.css";

export type FormResult = { error?: string; saved?: true } | null;

/** The foot of a form: what went wrong, the one main button, and "Saved." beside it. */
export function FormEnd({ result, pending, disabled, label = "Save", busy = "Saving...", children }: {
  result?: FormResult; pending?: boolean; disabled?: boolean; label?: ReactNode; busy?: string; /** Quiet buttons after the main one. */ children?: ReactNode;
}) {
  return (
    <>
      {result?.error && <p className={f.error} role="alert">{result.error}</p>}
      <div className={f.actions}>
        <button type="submit" className="btn primary" disabled={pending || disabled}>{pending ? busy : label}</button>
        {children}
        {result?.saved && <span className={f.ok} role="status">Saved.</span>}
      </div>
    </>
  );
}
