import Link from "next/link";
import { dueLabel, dueOfTask } from "@/lib/due";
import { en } from "@/lib/en";
import s from "./tasks.module.css";

type When = string | Date | null;
export interface OpenTask { id: number; title: string; dueDate: When; startsAt?: When; type: string | null; /** Its tags: they say whether the hour was agreed. */ setMembership?: string[] | null; assignedTo: { name: string } | null }

const date = (d: When | undefined) => (d ? new Date(d) : null);

/** What somebody still has to do for this opportunity. */
export function Tasks({ tasks }: { tasks: OpenTask[] }) {
  const now = new Date();
  return (
    <ul className={s.list}>
      {tasks.map((t) => {
        const at = dueOfTask({ ...t, dueDate: date(t.dueDate), startsAt: date(t.startsAt) }), due = at && dueLabel(at, now);
        return (
          <li key={t.id}>
            <Link href={`/tasks/${t.id}`}>{en(t.title)}</Link>
            <span>{t.assignedTo && `${t.assignedTo.name}, `}<span className={due?.late ? s.late : undefined}>{due?.text ?? "no date"}</span></span>
          </li>
        );
      })}
    </ul>
  );
}
