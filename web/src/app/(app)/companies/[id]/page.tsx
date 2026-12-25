import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CompanyDetailClient } from "./CompanyDetailClient";
import { PipelineStatusBadge } from "@/components/PipelineStatusBadge";
import { getTagsForEntity } from "@/app/actions/tags";
import { getEntityHistory } from "@/app/actions/audit";
import { getCompanyAttributes } from "@/app/actions/company-attributes";
import { serializeDates } from "@/lib/serialize";
import { serializeTaskCost } from "@/lib/tasks/costing";
import { isConnected } from "@/lib/integrations/google_maps";
import k from "@/components/astryx/page.module.css";
import s from "../companies.module.css";
import { Opportunities } from "@/components/opportunities/Opportunities";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { Jobs } from "@/components/work/Jobs";
import { works } from "@/lib/work/read";
import { NewOpportunity } from "@/components/opportunities/NewOpportunity";
import { opportunitiesOf } from "@/lib/opportunities/list";
import { fullName } from "@/lib/utils";
import { currentTenantId } from "@/lib/access/current";

// One neutral avatar style (taste rules): no per-name colours.

export default async function CompanyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  const companyId = parseInt(id, 10);
  if (isNaN(companyId)) notFound();

  const [company, contacts, interactions, tasks, invoices, appEvents, initialTags, auditEntries, attributes, opportunities, jobs] = await Promise.all([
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
    db.invoice.findMany({
      where: { companyId, tenantId },
      select: { netAmount: true, issuedDate: true },
      orderBy: { issuedDate: "asc" },
      take: 24,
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
  ]);

  if (!company) notFound();

  // Revenue sparkline — real invoice amounts only, no fabrication
  const revenueSeries = invoices
    .filter((inv) => inv.netAmount != null)
    .map((inv) => Number(inv.netAmount));

  // Engagement breakdown by type
  const typeCounts: Record<string, number> = {};
  for (const i of interactions) {
    const t = i.type ?? "note";
    typeCounts[t] = (typeCounts[t] ?? 0) + 1;
  }
  const engagementBreakdown = [
    { label: "Call",              value: typeCounts.call       ?? 0, color: "var(--ui-chart-1)"   },
    { label: "Email",              value: typeCounts.email      ?? 0, color: "var(--ui-chart-2)"    },
    { label: "Meeting",         value: typeCounts.meeting    ?? 0, color: "var(--ui-chart-3)" },
    { label: "Site visit",value: typeCounts.site_visit ?? 0, color: "var(--ui-chart-4)"  },
  ].filter((e) => e.value > 0);
  if (!engagementBreakdown.length) {
    engagementBreakdown.push({ label: "No data", value: 1, color: "var(--ui-surface-muted)" });
  }

  // KPI strip
  const openTasks = tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length;
  const kpis = [
    { label: "Invoices",         value: invoices.length },
    { label: "Contacts",     value: contacts.filter(c => !c.endedAt).length },
    { label: "Open tasks", value: openTasks },
    { label: "Interactions",     value: interactions.length },
  ];

  const initials = company.name.slice(0, 3).toUpperCase();
  const mapsConnected = await isConnected();

  return (
    <div className="mount">
      {/* Back + pipeline badge row */}
      <div className={s.topRow}>
        <Link href="/companies" className={k.back}>
          <ArrowLeft className="size-4" />
          Back to companies
        </Link>
        <PipelineStatusBadge status={company.pipelineStatus} />
      </div>

      <CompanyDetailClient
        company={serializeDates(company)}
        contacts={serializeDates(contacts)}
        interactions={serializeDates(interactions)}
        tasks={serializeDates(tasks).map(serializeTaskCost)}
        appEvents={serializeDates(appEvents)}
        mapsConnected={mapsConnected}
        revenueSeries={revenueSeries}
        engagementBreakdown={engagementBreakdown}
        kpis={kpis}
        initials={initials}
        initialTags={initialTags}
        auditEntries={serializeDates(auditEntries)}
        attributes={serializeDates(attributes)}
        opportunities={<>
          {!company.deletedAt && <NextStepOf of={{ companyId }} name={company.name} busy={opportunities.some((o) => !o.closed) || jobs.some((j) => !j.finished)} />}
          <Jobs rows={jobs} />
          <Opportunities rows={opportunities} of="company" action={!company.deletedAt && (
            <NewOpportunity company={{ id: company.id, name: company.name }} people={contacts.filter((c) => !c.endedAt && !c.person.deletedAt).map((c) => ({ id: c.personId, name: fullName(c.person.firstName, c.person.lastName) }))} />
          )} />
        </>}
      />
    </div>
  );
}
