"use client";

import { useState } from "react";
import { isDayOnly } from "@/lib/day";
import { shortDate } from "@/lib/short-date";
import { formatDateTime } from "@/lib/utils";
import type { TimelineEntry } from "./Timeline";
import s from "./timeline.module.css";

const HOUR = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" });
/** The hour is said while it still matters; the full date is in the tooltip. */
const RECENT_MS = 14 * 86_400_000;

export function TimelineRow({ item, now }: { item: TimelineEntry; now: Date }) {
  const [open, setOpen] = useState(false);
  const { icon: Icon, body } = item, at = new Date(item.at);
  const long = !!body && (body.length > 160 || body.split("\n").length > 2);
  const when = `${shortDate(at, now)}${!isDayOnly(at) && Math.abs(now.getTime() - at.getTime()) < RECENT_MS ? ` ${HOUR.format(at)}` : ""}`;
  return (
    <li className={s.row}>
      <Icon className={s.icon} size={16} strokeWidth={1.8} aria-hidden />
      <div className={s.head}>
        <span className={s.title}>{item.title}{item.extra && <span className={s.extra}>{item.extra}</span>}</span>
        <span className={s.meta}>{item.by && <>{item.by}, </>}<time dateTime={at.toISOString()} title={formatDateTime(at)}>{when}</time></span>
      </div>
      {body && <p className={s.body} data-cut={(long && !open) || undefined}>{body}</p>}
      {long && <button type="button" className={`btn-text ${s.open}`} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "More"}</button>}
    </li>
  );
}
