import Link from "next/link";
import { db } from "@/lib/db";
import { fullName, formatRelativeTime } from "@/lib/utils";
import { LEAD_OUTCOME_LABEL, type LeadOutcome } from "@/lib/leads/outcomes";
import { lostReasonLabel } from "@/lib/leads/lifecycle";
import s from "../queue/queue.module.css";
import { currentTenantId } from "@/lib/access/current";
import { MAIN_PERSON, withMain } from "@/lib/opportunities/main-contact";

const PAGE_SIZE = 30;
export const closedWhere = (tenantId: number) => ({ tenantId, OR: [{ outcome: { not: "open" } }, { convertedDealId: { not: null } }] });

export async function ClosedList({ page, total }: { page: number; total: number }) {
  const tenantId = await currentTenantId();
  const rows = await db.lead.findMany({
    where: closedWhere(tenantId),
    include: {
      company: { select: { id: true, name: true } },
      people: MAIN_PERSON, contact: { select: { person: { select: { firstName: true, lastName: true } } } },
    },
    orderBy: [{ closedAt: { sort: "desc", nulls: "last" } }, { convertedAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });
  const totalPages = Math.ceil(total / PAGE_SIZE);
  const pageHref = (p: number) => `/leads?view=closed&page=${p}`;

  if (total === 0) return <span className={s.muted}>Nothing closed yet.</span>;
  return (
    <div>
      {rows.map(withMain).map((l) => {
        const personName = l.contact?.person
          ? fullName(l.contact.person.firstName, l.contact.person.lastName)
          : ((l.customFields as Record<string, unknown> | null)?.contact_name as string | undefined);
        return (
          <div key={l.id} className={s.row}>
            <Link href={`/leads/${l.id}`} className={s.name} style={{ flex: "1 1 220px" }}>
              {l.serviceInterest || l.subject || "Enquiry"}
            </Link>
            {l.company && <Link href={`/companies/${l.company.id}`} className={s.link} style={{ width: 180 }}>{l.company.name}</Link>}
            <span className={s.muted} style={{ width: 150 }}>{personName || "-"}</span>
            <span className={s.muted} style={{ width: 90 }}>{formatRelativeTime(l.closedAt ?? l.convertedAt)}</span>
            {l.convertedDealId ? (
              <span className={s.muted} style={{ width: 150 }}>Won</span>
            ) : (
              <span className={s.muted} style={{ width: 150 }}>
                {LEAD_OUTCOME_LABEL[l.outcome as LeadOutcome] ?? l.outcome}
                {l.lostReason ? `, ${lostReasonLabel(l.lostReason)}` : ""}
              </span>
            )}
          </div>
        );
      })}
      {(totalPages > 1 || page > totalPages) && (
        <div className={s.pager}>
          <span className={s.muted}>
            {rows.length === 0 ? `0 / ${total.toLocaleString("en-GB")}` : `${(page - 1) * PAGE_SIZE + 1}-${Math.min(page * PAGE_SIZE, total)} / ${total.toLocaleString("en-GB")}`}
          </span>
          <div style={{ display: "flex", gap: 16 }}>
            {page > totalPages && <Link href={pageHref(1)} className={s.link}>Back to page 1</Link>}
            {page > 1 && page <= totalPages && <Link href={pageHref(page - 1)} className={s.link}>Previous</Link>}
            {page < totalPages && <Link href={pageHref(page + 1)} className={s.link}>Next</Link>}
          </div>
        </div>
      )}
    </div>
  );
}
