import type { ReactNode } from "react";
import s from "./empty.module.css";

/** A list with nothing in it: one short line, and what to do next as a button. */
export function Empty({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return <div className={s.empty}><div>{children}</div>{action}</div>;
}
