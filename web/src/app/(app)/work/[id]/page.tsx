import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { currentTenantId } from "@/lib/access/current";
import { en } from "@/lib/en";
import { worksInTenant } from "@/lib/access/membership";
import { serializeDates } from "@/lib/serialize";
import { withMain } from "@/lib/opportunities/main-contact";
import { titleOf } from "@/lib/opportunities/title";
import { factsOf, loadWork, nextVisit, openVisitsOf } from "@/lib/work/read";
import { whoToReach } from "@/lib/work/reach";
import { PAPER_EVENT, paperName } from "@/lib/work/papers";
import { isFinished } from "@/lib/work/work";
import { NextStepOf } from "@/components/next-step/NextStepOf";
import { fullName } from "@/lib/utils";
import { salesRules } from "@/lib/sales-setup";
import { WorkDetail } from "./WorkDetail";

interface Props { params: Promise<{ id: string }> }

/** The customer's name in the tab. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const work = /^\d{1,9}$/.test(id) && await db.work.findFirst({
    where: { id: Number(id), tenantId: await currentTenantId() }, select: { title: true, company: { select: { name: true } }, person: { select: { firstName: true, lastName: true } } },
  });
  return { title: work ? work.company?.name ?? (work.person ? fullName(work.person.firstName, work.person.lastName) : en(work.title)) : "Job" };
}

export default async function WorkPage({ params }: Props) {
  const tenantId = await currentTenantId();
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const [work, users] = await Promise.all([
    loadWork(tenantId, Number(id)),
    db.user.findMany({ where: { ...worksInTenant(tenantId), email: { not: { endsWith: "@system" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  if (!work) notFound();
  const now = new Date();
  const facts = factsOf(work, now);
  const open = openVisitsOf(work.tasks);
  const { phone, email } = whoToReach(work.person, withMain(work.lead), work.company?.id ?? null);
  const visit = nextVisit(open, now);
  const at = visit && work.tasks.find((t) => t.id === visit.id);
  return (
    <WorkDetail
        work={serializeDates({
          id: work.id, title: en(work.title), leadId: work.leadId, leadTitle: titleOf(work.lead), leadOpen: work.lead.outcome === "open",
          company: work.company, person: work.person, ownerId: work.assignedToId,
          phone, email,
          acceptedAt: work.acceptedAt, acceptedVia: work.acceptedVia, acceptedNote: work.acceptedNote, acceptedBy: work.acceptedBy?.name ?? null,
          invoiceNumber: work.invoiceNumber, cancelReason: work.cancelReason, quote: work.quote, documents: work.documents,
          papers: work.events.filter((e) => e.event === PAPER_EVENT).map((e) => ({ id: e.id, name: paperName(e.note ?? ""), at: e.at })),
          events: work.events.map((e) => ({ id: e.id, event: e.event, note: e.event === PAPER_EVENT ? paperName(e.note ?? "") : e.note, at: e.at, by: e.actorUser?.name ?? null })),
          visits: open.map((t) => ({ id: t.id, at: t.startsAt!.getTime() })),
          site: at ? [at.siteSettlement?.name, at.siteAddress].filter(Boolean).join(", ") || null : null,
        })}
        facts={facts}
        users={users}
        paymentDays={(await salesRules(tenantId)).paymentDays}
        next={isFinished(facts) && !(facts.kind === "demo" && work.lead.outcome === "open") && (work.company
          ? <NextStepOf of={{ companyId: work.company.id }} name={work.company.name} />
          : work.person && <NextStepOf of={{ personId: work.person.id }} name={fullName(work.person.firstName, work.person.lastName)} />)}
    />
  );
}
