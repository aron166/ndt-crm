import { CATEGORY_LABEL, STATUS_LABEL, TYPE_LABEL } from "@/app/(app)/tasks/labels";
import { isDayOnly } from "@/lib/day";

const TASK: Record<string, Record<string, string>> = { status: STATUS_LABEL, type: TYPE_LABEL, category: CATEGORY_LABEL };
const at = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", dateStyle: "medium", ...o });
const DAY = at({}), HOUR = at({ timeStyle: "short" });
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

/** PURE: one value of the audit log for a person: a code of a task in the words of the task list, a moment as a date. Anything else as it is. */
export function wordOf(entityType: string, field: string, value: unknown): unknown {
  if (typeof value !== "string") return value;
  if (ISO.test(value)) { const d = new Date(value); return (isDayOnly(d) ? DAY : HOUR).format(d); }
  return (entityType === "task" && TASK[field]?.[value]) || value;
}
