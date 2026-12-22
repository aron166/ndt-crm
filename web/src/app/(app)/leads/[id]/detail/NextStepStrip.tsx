"use client";

import { useState } from "react";
import { formatDateTime } from "@/lib/utils";
import { budapestDay, isDayOnly } from "@/lib/day";
import { MAX_ATTEMPTS } from "@/lib/leads/lifecycle";
import s from "./lead.module.css";

export function dueInfo(due: Date | string | null, now: Date = new Date()): { rel: string; color: string } | null {
  if (!due) return null;
  const d = new Date(due);
  const ms = d.getTime() - now.getTime();
  const dayDiff = budapestDay(d) - budapestDay(now);
  if (ms < 0 && !(dayDiff === 0 && isDayOnly(d))) {
    const hours = Math.floor(-ms / 3_600_000);
    // PROPOSAL copy
    return { rel: dayDiff <= -1 ? `${-dayDiff} napja lejárt` : `${Math.max(hours, 1)} órája lejárt`, color: "var(--ui-danger-text)" };
  }
  if (dayDiff === 0) return { rel: "ma", color: "var(--ui-warning-text)" };
  // PROPOSAL copy
  return { rel: dayDiff === 1 ? "holnap" : `${dayDiff} nap múlva`, color: "var(--ui-text)" };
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
  // PROPOSAL copy
  const facts = [
    due && nextDue ? (isDayOnly(new Date(nextDue)) ? due.rel : `${due.rel}, ${formatDateTime(nextDue)}`) : "nincs határidő",
    chasing ? `${attempts}. próbálkozás a ${MAX_ATTEMPTS}-ból` : null,
  ].filter(Boolean).join(" · ");
  return (
    <div key={status} data-u={urgency} className={`${s.strip} ${status !== initial ? "strip-moved" : ""}`}>
      <span className={s.k}>Következő lépés</span>
      <span className={s.v}>{nextAction || "Nincs megadva"}</span>
      <span className={s.due}>{facts}</span>
    </div>
  );
}
