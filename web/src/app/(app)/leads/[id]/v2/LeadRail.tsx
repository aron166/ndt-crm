import Link from "next/link";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Pick } from "@/components/frame/Pick";
import { Section } from "@/components/frame/Section";
import { Owes } from "@/components/customer/Owes";
import { LEAD_OUTCOMES, LEAD_OUTCOME_LABEL, type LeadOutcome } from "@/lib/leads/outcomes";
import { money as huf } from "@/lib/money";
import type { CustomerMoney } from "@/lib/work/customer-money";
import type { Lead, Row } from "./lead-types";
import { Tasks, type OpenTask } from "./Tasks";
import s from "@/components/customer/rail.module.css";

/** Beside the work: the company and what it owes, the facts of the opportunity, the business's own fields, its tasks. */
export function LeadRail({ lead, money, people, own, tasks, users, assignedTo, assigning, onAssign, ending, onOutcome, onEdit, facts }: {
  lead: Lead; money: CustomerMoney | null; people: React.ReactNode; own: React.ReactNode; tasks: OpenTask[];
  users: { id: number; name: string }[]; assignedTo: string; assigning: boolean; onAssign: (v: string) => void;
  ending: boolean; onOutcome: (v: LeadOutcome) => void; onEdit: () => void; facts: Row[];
}) {
  const c = lead.company;
  return (
    <>
      {people}
      {c && (
        <Section title="Company" link={{ href: `/companies/${c.id}`, label: "Open" }}>
          <Facts>
            {/* The band says the name; here only when nothing else is known. */}
            {!(money && money.owes + money.paid > 0) && !c.city && !c.website && <Fact label="Name"><Link href={`/companies/${c.id}`}>{c.name}</Link></Fact>}
            {money && money.owes > 0 && <Fact label="Owes"><Owes money={money} /></Fact>}
            {money && money.paid > 0 && <Fact label="Paid so far">{huf(money.paid)}</Fact>}
            <Fact label="Town">{c.city}</Fact>
            {c.website && <Fact label="Website"><a href={/^https?:/i.test(c.website) ? c.website : `https://${c.website}`} target="_blank" rel="noopener noreferrer">{c.website.replace(/^https?:\/\/|\/$/gi, "")}</a></Fact>}
          </Facts>
        </Section>
      )}
      <Section title="Details" action={<button type="button" className="btn-text" onClick={onEdit}>Change</button>}>
        <Facts>
          <Fact label="Owner">
            <span className={s.pick}><Pick id="lead-owner" label="Owner" value={assignedTo} disabled={assigning} onChange={(e) => onAssign(e.target.value)}>
              <option value="">None</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Pick></span>
          </Fact>
          {/* "Won" is not chosen: an accepted offer makes it. */}
          <Fact label="Result">
            {lead.outcome === "won" ? LEAD_OUTCOME_LABEL.won : (
              <span className={s.pick}><Pick label="Result" value={lead.outcome} disabled={ending} onChange={(e) => onOutcome(e.target.value as LeadOutcome)}>
                {LEAD_OUTCOMES.filter((o) => o !== "won").map((o) => <option key={o} value={o}>{LEAD_OUTCOME_LABEL[o]}</option>)}
              </Pick></span>
            )}
          </Fact>
          {facts.map((f) => <Fact key={f.label} label={f.label}>{f.hint ? <span title={f.hint}>{f.value}</span> : f.value}</Fact>)}
        </Facts>
      </Section>
      {own}
      {tasks.length > 0 && <Section title="Tasks" count={tasks.length} link={{ href: "/tasks", label: "All" }}><Tasks tasks={tasks} /></Section>}
    </>
  );
}
