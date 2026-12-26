import Link from "next/link";
import { dueLabel } from "@/lib/due";
import { en } from "@/lib/en";
import s from "./tasks.module.css";

export interface OpenTask { id: number; title: string; dueDate: string | Date | null; type: string | null; assignedTo: { name: string } | null }

/** What somebody still has to do for this opportunity. */
export function Tasks({ tasks }: { tasks: OpenTask[] }) {
  const now = new Date();
  return (
    <ul className={s.list}>
      {tasks.map((t) => {
        const due = t.dueDate ? dueLabel(new Date(t.dueDate), now) : null;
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
