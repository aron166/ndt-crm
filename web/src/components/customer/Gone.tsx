import t from "./record.module.css";

/** A deleted company or person: said first, with the way back. */
export function Gone({ children, pending, onRestore }: { children: React.ReactNode; pending: boolean; onRestore: () => void }) {
  return <div className={t.ask} data-danger><p>{children}</p><button type="button" className="btn primary" disabled={pending} onClick={onRestore}>Restore</button></div>;
}
