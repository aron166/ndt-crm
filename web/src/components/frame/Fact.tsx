import type { ReactNode } from "react";
import s from "./facts.module.css";

/** One property. Without a value it is not there. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  if (children == null || children === "" || children === false) return null;
  return <div className={s.row}><dt>{label}</dt><dd>{children}</dd></div>;
}
