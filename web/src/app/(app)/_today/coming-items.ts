// PURE: what falls on the coming days, from the opportunities, the jobs and the tasks.
import type { ComingItem } from "@/lib/dashboard/coming";
import { isDayOnly } from "@/lib/day";
import { en } from "@/lib/en";
import type { WorkRow } from "@/lib/work/read";
import { whatIs } from "@/lib/work/work";
import { isPayment, stepType, withoutName, type TodayTask } from "./needs";
import type { OpenLead } from "./open-leads";

export function leadItem(r: OpenLead): ComingItem[] {
  const at = r.pausedUntil ?? r.nextDue;
  if (!at) return [];
  const type = stepType(r.nextAction);
  return [{ key: `l${r.id}`, leadId: r.id, at, booked: type === "visit" && !isDayOnly(at), type, name: en(r.name), what: r.nextAction && en(r.nextAction), href: `/leads/${r.id}?from=ma`, amount: r.value }];
}

export function jobItem(w: WorkRow): ComingItem[] {
  if (w.finished || !w.due) return [];
  const booked = !isDayOnly(w.due);
  return [{ key: `w${w.id}`, leadId: w.leadId, at: w.due, booked, type: booked ? "visit" : isPayment(w.step) ? "payment" : "job", name: w.customer, what: booked ? w.step : [w.step, whatIs(w.title, w.kind)].join(", "), href: `/work/${w.id}`, amount: w.net || null }];
}

export function taskItem(t: TodayTask & { booked: boolean }): ComingItem {
  const meeting = t.type === "meeting", at = (meeting && t.startsAt) || t.due;
  return {
    key: `t${t.id}`, leadId: t.leadId, at, booked: !isDayOnly(at) && (meeting ? t.startsAt != null : t.booked), type: meeting ? "visit" : t.type === "call" ? "call" : "task",
    name: en(t.context ?? t.title), what: t.context && en(withoutName(t.title, t.context)), href: t.leadId != null ? `/leads/${t.leadId}?from=ma` : `/tasks/${t.id}`, amount: null,
  };
}
