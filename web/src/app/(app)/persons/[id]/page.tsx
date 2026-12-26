import type { Metadata } from "next";
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { PersonDetailClient } from "./PersonDetailClient";
import { getTagsForEntity } from "@/app/actions/tags";
import { getEntityHistory } from "@/app/actions/audit";
import { serializeDates } from "@/lib/serialize";
import { serializeTaskCost } from "@/lib/tasks/costing";
import { Opportunities } from "@/components/opportunities/Opportunities";
import { customerMoney } from "@/lib/work/customer-money";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { Jobs } from "@/components/work/Jobs";
import { works } from "@/lib/work/read";
import { NewOpportunity } from "@/components/opportunities/NewOpportunity";
import { opportunitiesOf } from "@/lib/opportunities/list";
import { familyFirst } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";

interface Props { params: Promise<{ id: string }>; /** ?edit=email from the page of a company: the details are open on that field. */ searchParams: Promise<{ edit?: string }> }

/** Their name in the tab. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = parseInt((await params).id, 10);
  const person = isNaN(id) ? null : await db.person.findFirst({ where: { id, tenantId: await currentTenantId() }, select: { firstName: true, lastName: true } });
  return { title: familyFirst(person) ?? "Person" };
}

export default async function PersonDetailPage({ params, searchParams }: Props) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  const personId = parseInt(id, 10);
  if (isNaN(personId)) notFound();

  const [person, contacts, interactions, tasks, conversations, initialTags, auditEntries, opportunities, jobs, money] = await Promise.all([
    db.person.findFirst({ where: { id: personId, tenantId } }),
    db.contact.findMany({
      where: { personId, tenantId },
      include: { company: true },
      orderBy: [{ endedAt: "asc" }, { startedAt: "desc" }],
    }),
    db.interaction.findMany({
      where: { personId, tenantId },
      select: {
        id: true, type: true, direction: true, outcome: true, notes: true, occurredAt: true,
      },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    db.task.findMany({
      where: { personId, tenantId, parentTaskId: null },
      include: { _count: { select: { subTasks: true } } },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }],
    }),
    db.conversation.findMany({
      where: { personId, tenantId },
      include: {
        agent: { select: { id: true, name: true, role: true, owner: true } },
        messages: { orderBy: { createdAt: "asc" } },
      },
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
    getTagsForEntity("person", personId),
    getEntityHistory("person", personId),
    opportunitiesOf(tenantId, { personId }),
    works(tenantId, { personId }),
    // What their company owes is said on the page of the company.
    customerMoney(tenantId, { personId, companyId: null }),
  ]);

  if (!person) notFound();
  const startAt = (await searchParams).edit === "email" && !person.deletedAt ? "email" as const : undefined;

  const open = opportunities.filter((o) => !o.closed);
  return (
    <PersonDetailClient
      person={serializeDates(person)}
      contacts={serializeDates(contacts)}
      interactions={serializeDates(interactions)}
      tasks={serializeDates(tasks).map(serializeTaskCost)}
      conversations={serializeDates(conversations)}
      initialTags={initialTags}
      auditEntries={serializeDates(auditEntries)}
      startAt={startAt}
      open={{ count: open.length, value: open.reduce((sum, o) => sum + (o.value ?? 0), 0) }}
      money={money}
      main={!person.deletedAt && <NewOpportunity person={{ id: person.id, name: familyFirst(person) ?? "No name" }} companies={contacts.filter((c) => !c.endedAt && !c.company.deletedAt).map((c) => ({ id: c.companyId, name: c.company.name }))} />}
      next={!person.deletedAt && <NextStepOf of={{ personId }} name={familyFirst(person) ?? "No name"} busy={open.length > 0 || jobs.some((j) => !j.finished)} />}
    >
      <Opportunities rows={opportunities} of="person" />
      <Jobs rows={jobs} />
    </PersonDetailClient>
  );
}
