import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { PersonDetailClient } from "./PersonDetailClient";
import { getTagsForEntity } from "@/app/actions/tags";
import { getEntityHistory } from "@/app/actions/audit";
import { serializeDates } from "@/lib/serialize";
import { serializeTaskCost } from "@/lib/tasks/costing";
import { Opportunities } from "@/components/opportunities/Opportunities";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { Jobs } from "@/components/work/Jobs";
import { works } from "@/lib/work/read";
import { NewOpportunity } from "@/components/opportunities/NewOpportunity";
import { opportunitiesOf } from "@/lib/opportunities/list";
import { fullName } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";

// One neutral avatar style (taste rules): no per-name colours.

export default async function PersonDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  const personId = parseInt(id, 10);
  if (isNaN(personId)) notFound();

  const [person, contacts, interactions, tasks, conversations, initialTags, auditEntries, opportunities, jobs] = await Promise.all([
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
  ]);

  if (!person) notFound();

  return (
    <div className="mount" data-canvas>
      <PersonDetailClient
        person={serializeDates(person)}
        contacts={serializeDates(contacts)}
        interactions={serializeDates(interactions)}
        tasks={serializeDates(tasks).map(serializeTaskCost)}
        conversations={serializeDates(conversations)}
        initialTags={initialTags}
        auditEntries={serializeDates(auditEntries)}
        next={!person.deletedAt && <NextStepOf of={{ personId }} name={fullName(person.firstName, person.lastName)} busy={opportunities.some((o) => !o.closed) || jobs.some((j) => !j.finished)} />}
      >
        <Opportunities rows={opportunities} of="person" action={!person.deletedAt && (
          <NewOpportunity person={{ id: person.id, name: fullName(person.firstName, person.lastName) }} companies={contacts.filter((c) => !c.endedAt && !c.company.deletedAt).map((c) => ({ id: c.companyId, name: c.company.name }))} />
        )} />
        <Jobs rows={jobs} />
      </PersonDetailClient>
    </div>
  );
}
