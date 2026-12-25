"use client";

import { useState } from "react";
import { formatDateTime } from "@/lib/utils";
import { budapestDay, isDayOnly } from "@/lib/day";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import s from "./lead.module.css";
import { en } from "@/lib/en";

export function dueInfo(due: Date | string | null, now: Date = new Date()): { rel: string; color: string } | null {
  if (!due) return null;
  const d = new Date(due);
  const ms = d.getTime() - now.getTime();
  const dayDiff = budapestDay(d) - budapestDay(now);
  if (ms < 0 && !(dayDiff === 0 && isDayOnly(d))) {
    const hours = Math.floor(-ms / 3_600_000);
    return { rel: dayDiff <= -1 ? `${-dayDiff} ${dayDiff === -1 ? "day" : "days"} late` : `${Math.max(hours, 1)} ${hours <= 1 ? "hour" : "hours"} late`, color: "var(--ui-danger-text)" };
  }
  if (dayDiff === 0) return { rel: "today", color: "var(--ui-warning-text)" };
  return { rel: dayDiff === 1 ? "tomorrow" : `in ${dayDiff} days`, color: "var(--ui-text)" };
}

/** Signature element: the next step and its time on one band, coloured by urgency. */
export function NextStepStrip({ status, nextAction, nextDue, attempts }: {
  status: string;
  nextAction: string | null;
  nextDue: Date | string | null;
  attempts: number;
}) {
  // Animate only after the stage actually changed, never on first paint.
  const [initial] = useState(status);
  const due = dueInfo(nextDue);
  const urgency = !due ? "later" : due.color === "var(--ui-danger-text)" ? "overdue" : due.color === "var(--ui-warning-text)" ? "today" : "later";
  // The counter means something only while we are still trying to reach them.
  const chasing = (status === "new" || status === "contacting") && attempts > 0;
  const facts = [
    due && nextDue ? (isDayOnly(new Date(nextDue)) ? due.rel : `${due.rel}, ${formatDateTime(nextDue)}`) : "no due date",
    chasing ? `attempt ${attempts} of ${MAX_ATTEMPTS}` : null,
  ].filter(Boolean).join(" · ");
  return (
    <div key={status} data-u={urgency} className={`${s.strip} ${status !== initial ? "strip-moved" : ""}`}>
      <span className={s.k}>Next step</span>
      <span className={s.v}>{en(nextAction) || "Not set"}</span>
      <span className={s.due}>{facts}</span>
    </div>
  );
}
