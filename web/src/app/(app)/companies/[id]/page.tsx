import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { CompanyDetailClient } from "./CompanyDetailClient";
import { getTagsForEntity } from "@/app/actions/tags";
import { getEntityHistory } from "@/app/actions/audit";
import { getCompanyAttributes } from "@/app/actions/company-attributes";
import { serializeDates } from "@/lib/serialize";
import { serializeTaskCost } from "@/lib/tasks/costing";
import { Opportunities } from "@/components/opportunities/Opportunities";
import { OwnFields } from "@/components/own-fields/OwnFields";
import { ownValues } from "@/lib/own-fields";
import { ownFields } from "@/lib/sales-setup";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { Jobs } from "@/components/work/Jobs";
import { works } from "@/lib/work/read";
import { NewOpportunity } from "@/components/opportunities/NewOpportunity";
import { opportunitiesOf } from "@/lib/opportunities/list";
import { isConnected } from "@/lib/integrations/google_maps";
import { fullName } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";

export default async function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  const companyId = parseInt(id, 10);
  if (isNaN(companyId)) notFound();

  const [company, contacts, interactions, tasks, appEvents, initialTags, auditEntries, attributes, opportunities, jobs, fields, maps] = await Promise.all([
    db.company.findFirst({ where: { id: companyId, tenantId } }),
    db.contact.findMany({
      where: { companyId, tenantId },
      include: { person: true },
      orderBy: [{ endedAt: "asc" }, { startedAt: "desc" }],
    }),
    db.interaction.findMany({
      where: { companyId, tenantId },
      select: {
        id: true, type: true, direction: true, outcome: true, notes: true, occurredAt: true,
        person: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { occurredAt: "desc" },
      take: 50,
    }),
    db.task.findMany({
      where: { companyId, tenantId, parentTaskId: null },
      include: { _count: { select: { subTasks: true } } },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }],
    }),
    db.appEvent.findMany({
      where: { companyId, tenantId },
      include: { agent: { select: { id: true, name: true, owner: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    getTagsForEntity("company", companyId),
    getEntityHistory("company", companyId),
    getCompanyAttributes(companyId),
    opportunitiesOf(tenantId, { companyId }),
    works(tenantId, { companyId }),
    ownFields(tenantId),
    isConnected(),
  ]);

  if (!company) notFound();

  return (
    <div className="mount" data-canvas>
      <CompanyDetailClient
        company={serializeDates(company)}
        contacts={serializeDates(contacts)}
        interactions={serializeDates(interactions)}
        tasks={serializeDates(tasks).map(serializeTaskCost)}
        appEvents={serializeDates(appEvents)}
        initialTags={initialTags}
        auditEntries={serializeDates(auditEntries)}
        attributes={serializeDates(attributes)}
        maps={maps}
        next={!company.deletedAt && <NextStepOf of={{ companyId }} name={company.name} busy={opportunities.some((o) => !o.closed) || jobs.some((j) => !j.finished)} />}
        own={fields.company.length > 0 && <OwnFields on="company" id={companyId} fields={fields.company} values={ownValues(company.customFields)} locked={company.deletedAt != null} />}
      >
        <Opportunities rows={opportunities} of="company" action={!company.deletedAt && (
          <NewOpportunity company={{ id: company.id, name: company.name }} people={contacts.filter((c) => !c.endedAt && !c.person.deletedAt).map((c) => ({ id: c.personId, name: fullName(c.person.firstName, c.person.lastName) }))} />
        )} />
        <Jobs rows={jobs} />
      </CompanyDetailClient>
    </div>
  );
}
