import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import type { ListedStep } from "@/lib/next-steps";
import s from "./next-step.module.css";

/** In a list: what comes next with this customer, and when. */
export function StepCell({ step, now }: { step: ListedStep | undefined; now: Date }) {
  if (!step) return <span className={s.empty}>-</span>;
  const due = dueLabel(step.due, now, true);
  return <span className={s.cell}><span>{en(step.title)}</span><span className={due.late ? s.late : s.empty}>{due.text}</span></span>;
}
