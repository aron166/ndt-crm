import Link from "next/link";
import rail from "@/components/customer/rail.module.css";
import t from "@/components/customer/record.module.css";
import { topicOf } from "@/lib/opportunities/title";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Pick } from "@/components/frame/Pick";
import { Section } from "@/components/frame/Section";
import { visitLabel } from "@/lib/leads/next-move";
import { formatDate } from "@/lib/utils";
import { ACCEPTED_VIA_LABEL, WORK_KIND_LABEL, type AcceptedVia, type WorkFacts } from "@/lib/work/work";
import type { WorkView } from "./work-types";

/** The facts of the job, whose it is, and what was agreed. */
export function WorkRail({ work, facts, users, pending, onOwner }: { work: WorkView; facts: WorkFacts; users: { id: number; name: string }[]; pending: boolean; onOwner: (id: number) => void }) {
  return (
    <>
      <Section title="Details">
        <Facts>
          <Fact label="Owner">
            <span className={rail.pick}><Pick id="work-owner" label="Who does this job" value={work.ownerId ?? ""} disabled={pending} onChange={(e) => e.target.value && onOwner(Number(e.target.value))}>
              {work.ownerId == null && <option value="">None</option>}
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Pick></span>
          </Fact>
          <Fact label="Kind">{WORK_KIND_LABEL[facts.kind]}</Fact>
          <Fact label="Booked for">{facts.visitAt && !facts.doneAt && visitLabel({ id: 0, at: facts.visitAt.getTime() })}</Fact>
          <Fact label="Site">{!facts.doneAt && work.site}</Fact>
          <Fact label="Handed over">{facts.startedAt && formatDate(facts.startedAt)}</Fact>
          <Fact label="Done">{facts.doneAt && formatDate(facts.doneAt)}</Fact>
          <Fact label="Invoiced">{facts.invoicedAt && formatDate(facts.invoicedAt)}</Fact>
          <Fact label="Invoice">{work.invoiceNumber}</Fact>
          <Fact label="Payment due">{facts.paymentDue && !facts.paidAt && formatDate(facts.paymentDue)}</Fact>
          <Fact label="Paid">{facts.paidAt && formatDate(facts.paidAt)}</Fact>
          <Fact label="Phone">{work.phone && <a href={`tel:${work.phone.replace(/[^\d+]/g, "")}`}>{work.phone}</a>}</Fact>
          <Fact label="Email">{work.email && <a href={`mailto:${work.email}`}>{work.email}</a>}</Fact>
        </Facts>
      </Section>
      <Section title="What was agreed">
        <Facts>
          <Fact label="Accepted">{formatDate(work.acceptedAt)}</Fact>
          <Fact label="How">{ACCEPTED_VIA_LABEL[work.acceptedVia as AcceptedVia | "before"] ?? work.acceptedVia}</Fact>
          <Fact label="Confirmed by">{work.acceptedBy}</Fact>
          <Fact label="Opportunity"><Link href={`/leads/${work.leadId}`}>{topicOf(work.leadTitle) ?? "Open"}</Link></Fact>
        </Facts>
        {work.acceptedNote && <p className={t.text}>{work.acceptedNote}</p>}
      </Section>
    </>
  );
}
