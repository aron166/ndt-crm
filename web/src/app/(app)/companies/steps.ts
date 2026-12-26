import { budapestDay } from "@/lib/day";
import { isLate } from "@/lib/due";
import type { ListedStep } from "@/lib/next-steps";

/** The parts of the band over the companies: when their next step falls. Each is a filter of the list. */
export const STEP_KEYS = ["late", "week", "later", "none"] as const;
export type StepKey = (typeof STEP_KEYS)[number];
export const STEP_LABEL: Record<StepKey, string> = { late: "Next step late", week: "Next 7 days", later: "Later", none: "No next step" };
export const stepKey = (asked: string | undefined): StepKey | null => STEP_KEYS.find((k) => k === asked) ?? null;

export function stepWhen(step: ListedStep | undefined, now: Date): StepKey {
  if (!step) return "none";
  if (isLate(step.due, now)) return "late";
  return budapestDay(step.due) - budapestDay(now) < 7 ? "week" : "later";
}

/** PURE: how many companies fall into each part, who is late the longest, and the companies of the asked part, the soonest step first. */
export function planOf(ids: readonly number[], steps: ReadonlyMap<number, ListedStep>, now: Date, asked: StepKey | null): { counts: Record<StepKey, number>; ids: number[]; oldest: number | null } {
  const parts = Map.groupBy(ids, (id) => stepWhen(steps.get(id), now));
  const bySoonest = (list: number[]) => list.toSorted((a, b) => (steps.get(a)?.due.getTime() ?? 0) - (steps.get(b)?.due.getTime() ?? 0));
  return {
    counts: Object.fromEntries(STEP_KEYS.map((k) => [k, parts.get(k)?.length ?? 0])) as Record<StepKey, number>,
    ids: asked ? bySoonest(parts.get(asked) ?? []) : [...ids],
    oldest: bySoonest(parts.get("late") ?? [])[0] ?? null,
  };
}
