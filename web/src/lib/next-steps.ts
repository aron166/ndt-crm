import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { worksInTenant } from "@/lib/access/membership";
import { budapestDay, isDayOnly, wholeDay } from "@/lib/day";
import { db } from "@/lib/db";
import { whenOfTask } from "@/lib/due";
import { doNotCallIds } from "@/lib/leads/do-not-call";
import { atBudapest, budapestParts } from "@/lib/leads/lifecycle";
import { stepDues } from "@/lib/leads/step-due";
import { STEP_TYPES } from "./next-step-types";

// The next step of a customer with nothing open (V2 spec-changes, fix 5). It is a task on the company or the person that belongs to
// no opportunity and no job: it stands in Today with the rest, and there is no second list to keep.

const OPEN = ["created", "not_started", "in_progress"];

export type StepOf = { companyId: number } | { personId: number };
export interface NextStepRow { id: number; title: string; type: string | null; due: Date | null; ownerId: number | null; owner: string | null; companyId: number | null; personId: number | null }

const OWN: Prisma.TaskWhereInput = { leadId: null, workId: null, parentTaskId: null, status: { in: OPEN } };

/** Its own open steps, the first one due first; one without a date is last. */
export async function nextStepsOf(tenantId: number, of: StepOf): Promise<NextStepRow[]> {
  const rows = await db.task.findMany({
    where: { tenantId, ...OWN, ...of }, orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "asc" }],
    select: { id: true, title: true, type: true, dueDate: true, assignedToId: true, assignedTo: { select: { name: true } }, companyId: true, personId: true },
  });
  return rows.map((t) => ({ id: t.id, title: t.title, type: t.type, due: t.dueDate, ownerId: t.assignedToId, owner: t.assignedTo?.name ?? null, companyId: t.companyId, personId: t.personId }));
}

export interface ListedStep { title: string; /** With its hour only when that was agreed: the rule for late in lib/due.ts. */ due: Date }
/** What comes next with each of them, for the lists: their own step or that of an open opportunity, whichever is sooner. */
export async function nextStepIn(tenantId: number, kind: "company" | "person", ids: number[]): Promise<Map<number, ListedStep>> {
  if (ids.length === 0) return new Map();
  const key = kind === "company" ? "companyId" as const : "personId" as const;
  // Of a reply that waits for a check nothing is owed yet, as in Sales.
  const open = { tenantId, outcome: "open", convertedDealId: null, id: { notIn: await doNotCallIds(tenantId) } } satisfies Prisma.LeadWhereInput;
  const [tasks, leads] = await Promise.all([
    db.task.findMany({ where: { tenantId, ...OWN, [key]: { in: ids }, dueDate: { not: null } }, select: { title: true, type: true, dueDate: true, startsAt: true, setMembership: true, companyId: true, personId: true } }),
    db.lead.findMany({
      where: kind === "company" ? { ...open, companyId: { in: ids } } : { ...open, people: { some: { personId: { in: ids }, isMain: true } } },
      select: { id: true, status: true, nextAction: true, nextDue: true, recallDate: true, companyId: true, people: { where: { isMain: true }, select: { personId: true } } },
    }),
  ]);
  const dueOf = await stepDues(tenantId, leads.map((l) => l.id));
  const all = [
    ...tasks.map((t) => { const { at, agreed } = whenOfTask(t); return { id: t[key]!, title: t.title, due: agreed ? at! : wholeDay(at!) }; }),
    ...leads.flatMap((l) => { const due = dueOf(l); return due ? [{ id: (kind === "company" ? l.companyId : l.people[0]?.personId)!, title: l.nextAction ?? "Next step", due }] : []; }),
  ].sort((a, b) => a.due.getTime() - b.due.getTime());
  const first = new Map<number, ListedStep>();
  for (const { id, ...step } of all) if (!first.has(id)) first.set(id, step);
  return first;
}

const stepSchema = z.object({
  title: z.string().trim().min(2, "Say what the next step is").max(200),
  type: z.enum(STEP_TYPES, "Choose what kind of step it is"),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Give the next step a date"),
  ownerId: z.number({ error: "Choose who does it" }).int().positive(),
}).strict();
export type NextStepInput = z.input<typeof stepSchema>;
const changeSchema = stepSchema.partial();

/** The new day at the hour it had: "Tuesday instead" does not take the hour away. */
function movedTo(day: string, was: Date | null): Date {
  if (!was || isDayOnly(was)) return new Date(day); // UTC midnight: a day without an hour
  const [y, m, d] = day.split("-").map(Number);
  const { h, min } = budapestParts(was);
  return atBudapest(y, m, d, h, min);
}

/** Writes the step, or changes the one named by `taskId`: then only what is sent. A step always has a date and an owner. */
export async function saveNextStep(
  tenantId: number, of: StepOf, input: NextStepInput | Partial<NextStepInput>, taskId?: number | null, now: Date = new Date(),
): Promise<{ taskId: number } | { error: string }> {
  const parsed = (taskId != null ? changeSchema : stepSchema).safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid data" };
  const { title, type, day, ownerId } = parsed.data;
  const given = day === undefined ? null : new Date(day);
  if (given && Number.isNaN(given.getTime())) return { error: "Give the next step a date" };
  if (given && budapestDay(given) < budapestDay(now)) return { error: "The next step is in the past" };
  const live = { tenantId, deletedAt: null };
  const [customer, owner] = await Promise.all([
    "companyId" in of ? db.company.findFirst({ where: { id: of.companyId, ...live }, select: { id: true } }) : db.person.findFirst({ where: { id: of.personId, ...live }, select: { id: true } }),
    ownerId === undefined || db.user.findFirst({ where: { id: ownerId, ...worksInTenant(tenantId) }, select: { id: true } }),
  ]);
  if (!customer) return { error: "companyId" in of ? "Company not found" : "Person not found" };
  if (!owner) return { error: "User not found" };
  if (taskId != null) {
    const where = { id: taskId, tenantId, ...OWN, ...of };
    const was = await db.task.findFirst({ where, select: { dueDate: true, startsAt: true } });
    const dueDate = day === undefined ? undefined : movedTo(day, was?.startsAt ?? was?.dueDate ?? null);
    const { count } = await db.task.updateMany({ where, data: { title, type, assignedToId: ownerId, dueDate, ...(was?.startsAt ? { startsAt: dueDate } : {}) } });
    if (count === 0) return { error: "This step is done already. Refresh the page" };
    audit("task", taskId, "update", null, { ...(title !== undefined && { title }), ...(type && { type }), ...(day && { dueDate: day }), ...(ownerId && { assignedToId: ownerId }) }, { tenantId });
    return { taskId };
  }
  const task = await db.task.create({ data: { tenantId, ...of, title: title!, type, dueDate: given, assignedToId: ownerId, category: "revenue_generating", status: "created" }, select: { id: true } });
  audit("task", task.id, "create", null, { title, type, dueDate: day, assignedToId: ownerId, ...of }, { tenantId });
  return { taskId: task.id };
}
