import { SaleTable } from "@/components/customer/SaleTable";
import t from "@/components/customer/record.module.css";
import { Section } from "@/components/frame/Section";
import { en } from "@/lib/en";
import { KIND_LABEL } from "@/lib/leads/kinds";
import type { OpportunityRow } from "@/lib/opportunities/list";
import { PERSON_ROLE_LABEL } from "@/lib/opportunities/roles";
import { topicOf } from "@/lib/opportunities/title";
import { shortDate } from "@/lib/short-date";

/** Everything open with this company or person, and what came before. The main button of the page opens a new one. */
export function Opportunities({ rows, of }: { rows: OpportunityRow[]; of: "company" | "person" }) {
  const now = new Date();
  return (
    <Section title="Opportunities" count={rows.length || null}>
      {rows.length === 0 ? <p className={t.muted}>None yet.</p> : (
        <SaleTable label="Opportunities" nameLabel="Opportunity" rows={rows.map((r) => ({
          id: r.id, href: `/leads/${r.id}`, title: topicOf(r.title) ?? r.title,
          who: of === "company" ? r.mainContact : [r.company, ...r.roles.filter((x) => x !== "asked").map((x) => PERSON_ROLE_LABEL[x].toLowerCase())].filter(Boolean).join(", ") || null,
          mark: { kind: r.kind }, stage: r.pausedUntil ? `Paused until ${shortDate(r.pausedUntil, now)}` : KIND_LABEL[r.kind], over: r.closed,
          next: r.closed ? null : en(r.nextAction) ?? null, due: r.nextDue, value: r.value,
        }))} />
      )}
    </Section>
  );
}
