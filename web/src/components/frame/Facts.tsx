import type { ReactNode } from "react";
import s from "./facts.module.css";

/** The property rows of a rail: <Facts><Fact label="Town">Győr</Fact></Facts>. */
export function Facts({ children }: { children: ReactNode }) {
  return <dl className={s.facts}>{children}</dl>;
}
