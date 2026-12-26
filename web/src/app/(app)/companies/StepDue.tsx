import type { ListedStep } from "@/lib/next-steps";
import { dueLabel } from "@/lib/due";
import s from "@/components/next-step/due.module.css";

/** When a next step falls, in the words of Sales: "2 days late", "00:30, late", "today 14:00", "28 Dec". */
export function StepDue({ step, now }: { step: ListedStep; now: Date }) {
  const due = dueLabel(step.due, now);
  return <span className={s.due} data-late={due.late || undefined}>{due.text.replace(/^today (.+, late)$/, "$1")}</span>;
}
