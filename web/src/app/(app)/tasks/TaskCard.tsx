import type { ReactNode } from "react";
import Link from "next/link";
import { BOOKING_KIND_LABEL, isBookingKind } from "@/lib/booking/priority";
import { familyFirst } from "@/lib/utils";
import { whenDue } from "./days";
import { isOver, TYPE_LABEL } from "./labels";
import { wordsOf, type TaskRow } from "./task-row";
import s from "./task-board.module.css";

const TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** A task on the board: what, for whom, when. It is dragged by any part of it. */
export function TaskCard({ task: t, now, said, dragging, onDragStart, onDragEnd }: { task: TaskRow; now: Date; /** Why its last move was not saved. */ said?: ReactNode; dragging: boolean; onDragStart: () => void; onDragEnd: () => void }) {
  const person = familyFirst(t.person), over = isOver(t.status);
  const due = over ? null : whenDue(t, now);
  const facts = [TYPE_LABEL[t.type ?? ""] ?? t.type, t.estimatedMinutes ? `${t.estimatedMinutes} min` : null, t._count.subTasks > 0 ? `${t._count.subTasks} ${t._count.subTasks === 1 ? "subtask" : "subtasks"}` : null].filter(Boolean).join(", ");
  return (
    <article className={s.card} draggable data-dragging={dragging || undefined} data-over={over || undefined} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <Link href={`/tasks/${t.id}`} draggable={false} className={s.name}>{wordsOf(t)}</Link>
      {(t.company || person) && (
        <p className={s.who}>
          {t.company && <Link href={`/companies/${t.company.id}`} draggable={false}>{t.company.name}</Link>}
          {t.company && person && ", "}
          {person && <Link href={`/persons/${t.personId}`} draggable={false}>{person}</Link>}
        </p>
      )}
      {t.startsAt && <p className={due?.late ? s.late : undefined}>{TIME.format(t.startsAt)}{isBookingKind(t.bookingKind) && <span className={s.quiet}>, {BOOKING_KIND_LABEL[t.bookingKind].replace(/ \(.*\)/, "")}</span>}</p>}
      <p className={s.facts}>{due && !t.startsAt && <span className={due.late ? s.late : undefined}>{due.text}</span>}<span>{facts}</span></p>
      {said}
    </article>
  );
}
