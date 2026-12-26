import type { ReactNode } from "react";
import s from "./who.module.css";

/** The left part of the band of a record: the next step, who it is in large letters, and the ways to reach them. */
export function Who({ step, name, level = 1, sub, children }: {
  step?: ReactNode;
  name: ReactNode;
  /** 2 beside a list, where the page has its own h1. */
  level?: 1 | 2;
  /** The person, their work, the town. */
  sub?: ReactNode;
  /** Buttons. On a phone they are in the bar under the thumb (<PhoneBar>), so not here. */
  children?: ReactNode;
}) {
  const H = `h${level}` as const;
  return (
    <div className={s.who}>
      {step}
      <H className={s.name}>{name}</H>
      {sub && <p className={s.sub}>{sub}</p>}
      {children && <div className={s.reach}>{children}</div>}
    </div>
  );
}
