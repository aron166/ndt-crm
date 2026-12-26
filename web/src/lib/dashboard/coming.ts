// PURE: what the next days hold. A time agreed with somebody stands on its own line, the rest of the day is counted.
import { budapestDay } from "@/lib/day";

export type ComingType = "visit" | "call" | "offer" | "payment" | "job" | "task";
export interface ComingItem {
  key: string;
  /** One opportunity is on a day once, or with each hour agreed for it. Its bills and the steps of its jobs stand beside that. */
  leadId: number | null;
  at: Date;
  /** Somebody agreed this hour. */
  booked: boolean;
  type: ComingType;
  name: string;
  what: string | null;
  href: string;
  amount: number | null;
}
export interface ComingDay { key: number; label: string; booked: ComingItem[]; rest: ComingItem[]; /** "3 calls, 1 payment" */ words: string }

export const DAYS_AHEAD = 7;
const WORDS: Record<ComingType, [string, string]> = {
  visit: ["meeting", "meetings"], call: ["call", "calls"], offer: ["offer to send", "offers to send"], payment: ["payment due", "payments due"], job: ["job step", "job steps"], task: ["task", "tasks"],
};
const ORDER = Object.keys(WORDS) as ComingType[];
const name = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short" });

export function comingDays(items: ComingItem[], now: Date): ComingDay[] {
  const today = budapestDay(now);
  const sorted = items.toSorted((a, b) => Number(b.booked) - Number(a.booked) || a.at.getTime() - b.at.getTime());
  const byDay = Map.groupBy(sorted, (i) => budapestDay(i.at) - today);
  return Array.from({ length: DAYS_AHEAD }, (_, i): ComingDay => {
    const date = new Date((today + i + 1) * 86_400_000);
    const seen = new Set<string>();
    // The agreed ones come first: such an hour stands for the step and the tasks of its opportunity, and for the same hour from another record.
    const own = (byDay.get(i + 1) ?? []).filter((x) => {
      if (x.leadId == null || (!x.booked && (x.type === "payment" || x.type === "job"))) return true;
      const lead = String(x.leadId), hour = `${lead} ${x.at.getTime()}`;
      if (seen.has(x.booked ? hour : lead)) return false;
      seen.add(lead).add(hour);
      return true;
    });
    const rest = own.filter((x) => !x.booked);
    const words = ORDER.map((t) => [t, rest.filter((x) => x.type === t).length] as const).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${WORDS[t][n === 1 ? 0 : 1]}`).join(", ");
    return { key: today + i + 1, label: `${name.format(date)} ${date.getUTCDate()}`, booked: own.filter((x) => x.booked), rest, words };
  });
}
