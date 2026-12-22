import s from "./lead2.module.css";

/** A part of the page that folds: its name and how much is in it. */
export function Fold({ title, count, open, children }: { title: string; count: number; open?: boolean; children: React.ReactNode }) {
  return (
    <details className={s.details} open={open}>
      <summary>{title}{count > 0 && <span className={s.count}>{count}</span>}</summary>
      <div className={s.detailsBody}>{children}</div>
    </details>
  );
}
