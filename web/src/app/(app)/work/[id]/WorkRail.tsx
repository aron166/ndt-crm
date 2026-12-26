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
import { ACCEPTED_VIA_LABEL, type AcceptedVia, type WorkFacts } from "@/lib/work/work";
import type { WorkView } from "./work-types";

/** What the band and the history do not say: whose job it is, where it is, and what was agreed. */
export function WorkRail({ work, facts, users, pending, onOwner }: { work: WorkView; facts: WorkFacts; users: { id: number; name: string }[]; pending: boolean; onOwner: (id: number) => void }) {
  // One that was moved here from before has no history of its steps: then its days stand here.
  const told = (...events: string[]) => work.events.some((e) => events.includes(e.event));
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
          {/* The band has the next visit, but not once the work has started. */}
          <Fact label="Booked for">{facts.visitAt && facts.startedAt && !facts.doneAt && visitLabel({ id: 0, at: facts.visitAt.getTime() })}</Fact>
          <Fact label="Site">{!facts.doneAt && work.site}</Fact>
          <Fact label="Handed over">{facts.startedAt && !told("started") && formatDate(facts.startedAt)}</Fact>
          <Fact label="Done">{facts.doneAt && !told("done", "signed") && formatDate(facts.doneAt)}</Fact>
          <Fact label="Invoiced">{facts.invoicedAt && !told("invoiced") && formatDate(facts.invoicedAt)}</Fact>
          <Fact label="Invoice">{!told("invoiced") && work.invoiceNumber}</Fact>
          <Fact label="Paid">{facts.paidAt && !told("paid") && formatDate(facts.paidAt)}</Fact>
          <Fact label="Email">{work.email && <a href={`mailto:${work.email}`}>{work.email}</a>}</Fact>
        </Facts>
      </Section>
      <Section title="What was agreed">
        <Facts>
          <Fact label="Accepted">{!told("accepted") && formatDate(work.acceptedAt)}</Fact>
          <Fact label="How">{ACCEPTED_VIA_LABEL[work.acceptedVia as AcceptedVia | "before"] ?? work.acceptedVia}</Fact>
          <Fact label="Confirmed by">{!told("accepted") && work.acceptedBy}</Fact>
          <Fact label="Opportunity"><Link href={`/leads/${work.leadId}`}>{topicOf(work.leadTitle) ?? "Open"}</Link></Fact>
        </Facts>
        {work.acceptedNote && <p className={t.text}>{work.acceptedNote}</p>}
      </Section>
    </>
  );
}
