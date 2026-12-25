import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PersonDetailClient } from "./PersonDetailClient";
import { getTagsForEntity } from "@/app/actions/tags";
import { getEntityHistory } from "@/app/actions/audit";
import { serializeDates } from "@/lib/serialize";
import { serializeTaskCost } from "@/lib/tasks/costing";
import k from "@/components/astryx/page.module.css";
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

  // Engagement sparkline — interaction count per 2-week bucket, last 24 buckets
  const now = Date.now();
  const buckets = Array.from({ length: 24 }, (_, i) => {
    const bucketEnd = now - i * 14 * 24 * 3600 * 1000;
    const bucketStart = bucketEnd - 14 * 24 * 3600 * 1000;
    return interactions.filter((x) => {
      const t = new Date(x.occurredAt).getTime();
      return t >= bucketStart && t < bucketEnd;
    }).length;
  }).reverse();
  // Smooth with a floor so the line is never flat zero
  const engagementSeries = buckets;

  // Signal level based on recent interaction frequency
  const last30 = interactions.filter((x) => now - new Date(x.occurredAt).getTime() < 30 * 24 * 3600 * 1000).length;
  const last90 = interactions.filter((x) => now - new Date(x.occurredAt).getTime() < 90 * 24 * 3600 * 1000).length;
  const signalLevel = last30 >= 3 ? 6 : last30 >= 2 ? 5 : last30 >= 1 ? 4 : last90 >= 2 ? 3 : last90 >= 1 ? 2 : 1;

  const initials = [person.firstName?.[0], person.lastName?.[0]].filter(Boolean).join("").toUpperCase() || "?";

  return (
    <div>
      <Link href="/persons" className={k.back}>
        <ArrowLeft className="size-4" />
        Back to people
      </Link>

      <PersonDetailClient
        person={serializeDates(person)}
        contacts={serializeDates(contacts)}
        interactions={serializeDates(interactions)}
        tasks={serializeDates(tasks).map(serializeTaskCost)}
        conversations={serializeDates(conversations)}
        engagementSeries={engagementSeries}
        signalLevel={signalLevel}
        initials={initials}
        initialTags={initialTags}
        auditEntries={serializeDates(auditEntries)}
        opportunities={<>
          {!person.deletedAt && <NextStepOf of={{ personId }} name={fullName(person.firstName, person.lastName)} busy={opportunities.some((o) => !o.closed) || jobs.some((j) => !j.finished)} />}
          <Jobs rows={jobs} />
          <Opportunities rows={opportunities} of="person" action={!person.deletedAt && (
            <NewOpportunity person={{ id: person.id, name: fullName(person.firstName, person.lastName) }} companies={contacts.filter((c) => !c.endedAt && !c.company.deletedAt).map((c) => ({ id: c.companyId, name: c.company.name }))} />
          )} />
        </>}
      />
    </div>
  );
}
