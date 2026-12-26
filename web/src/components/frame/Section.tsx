import { useId, type ReactNode } from "react";
import { SectionHead, type SectionHeadProps } from "./SectionHead";
import s from "./section.module.css";

/** A part of a column: its head and what is in it. Sections under each other have a hairline between them, never a box. */
export function Section({ children, id, ...head }: SectionHeadProps & { children: ReactNode }) {
  const own = useId(), name = id ?? own;
  return <section className={s.section} aria-labelledby={name}><SectionHead id={name} {...head} />{children}</section>;
}
