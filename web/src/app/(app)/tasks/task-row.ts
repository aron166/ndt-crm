import type { CompletableTask } from "@/components/useTaskCompletion";
import { familyFirst } from "@/lib/utils";
import { withoutName } from "./days";
import { en } from "@/lib/en";

/** A task as the list and the board show it. */
export interface TaskRow {
  id: number;
  title: string;
  type: string | null;
  category: string | null;
  status: string;
  dueDate: Date | null;
  startsAt?: Date | null;
  completedAt?: Date | null;
  bookingKind?: string | null;
  setMembership?: string[];
  estimatedMinutes: number | null;
  description: string | null;
  companyId: number | null;
  personId: number | null;
  leadId: number | null;
  parentTaskId: number | null;
  company: { id: number; name: string } | null;
  person: { id: number; firstName: string | null; lastName: string | null } | null;
  assignedTo?: { id: number; name: string } | null;
  _count: { subTasks: number };
}

/** The words of a task without the name that stands beside it. */
export function wordsOf(t: TaskRow): string {
  const p = t.person;
  return withoutName(en(t.title), [t.company?.name, familyFirst(p), p && `${p.firstName} ${p.lastName}`]);
}

/** What the window after a tick needs to know. */
export const completable = (t: TaskRow): CompletableTask => ({
  id: t.id, title: t.title, type: t.type, companyId: t.companyId, personId: t.personId, leadId: t.leadId, companyName: t.company?.name, personName: familyFirst(t.person) ?? undefined,
});

/** What the edit window opens with. */
export const editable = (t: TaskRow) => ({
  id: t.id, title: t.title, type: t.type, category: t.category, status: t.status, dueDate: t.dueDate?.toISOString(), estimatedMinutes: t.estimatedMinutes, description: t.description,
  companyId: t.companyId ?? undefined, companyName: t.company?.name, personId: t.personId ?? undefined, personName: familyFirst(t.person) ?? undefined,
});
