import s from "./quick-view.module.css";

/** A gap in what we know, said in words. */
export function Missing({ children }: { children: React.ReactNode }) {
  return <span className={s.missing}>{children}</span>;
}
