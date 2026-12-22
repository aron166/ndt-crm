import s from "./lead2.module.css";

/** A closed part of the page: its name and how much is in it. */
export function Fold({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <details className={s.details}>
      <summary>{title}{count > 0 && <span className={s.count}>{count}</span>}</summary>
      <div className={s.detailsBody}>{children}</div>
    </details>
  );
}
