import { dueLabel } from "@/lib/due";
import s from "./due.module.css";

/** When a step falls: "tomorrow", "28 Dec", and in rust what is late. */
export function Due({ at, now }: { at: Date; now: Date }) {
  const due = dueLabel(at, now, true);
  return <span className={s.due} data-late={due.late || undefined}>{due.text}</span>;
}
