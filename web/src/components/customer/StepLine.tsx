import type { ReactNode } from "react";
import { isDayOnly } from "@/lib/day";
import { dueInfo } from "@/lib/due-info";
import { shortDate } from "@/lib/short-date";
import s from "./step-line.module.css";

const HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" });

/** The next step on a band: how late it is, what it is and when, and its two buttons. */
export function StepLine({ what, due, more, label = "Next step", children }: {
  /** Null: nothing is planned. */
  what: string | null;
  due: Date | string | null;
  /** Said after it: "attempt 2 of 5", who does it. */
  more?: ReactNode;
  label?: string | null;
  /** Done and Change. */
  children?: ReactNode;
}) {
  const now = new Date(), info = dueInfo(due, now), day = due ? new Date(due) : null;
  return (
    <div className={s.line}>
      <p className={s.words}>
        {label && <strong>{label}</strong>}
        {info && <span className={s.rel} style={{ color: info.color }}>{info.rel}</span>}
        <span className={s.what}>{what ?? "Not set"}{day && `, ${shortDate(day, now)}${isDayOnly(day) ? "" : ` ${HOUR.format(day)}`}`}</span>
        {more && <span className={s.more}>{more}</span>}
      </p>
      {children && <div className={s.buttons}>{children}</div>}
    </div>
  );
}
