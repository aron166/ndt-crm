import { SaleTable } from "@/components/customer/SaleTable";
import { Section } from "@/components/frame/Section";
import { topicOf } from "@/lib/opportunities/title";
import type { WorkRow } from "@/lib/work/read";
import { whatIs } from "@/lib/work/work";
import { stageWord } from "./list";

/** The jobs of a company, a person or an opportunity. Nothing is shown before the first one. */
export function Jobs({ rows }: { rows: WorkRow[] }) {
  if (rows.length === 0) return null;
  return (
    <Section title="Jobs" count={rows.length}>
      <SaleTable label="Jobs" nameLabel="Job" rows={rows.map((w) => ({
        id: w.id, href: `/work/${w.id}`, title: whatIs(topicOf(w.title) ?? w.title, w.kind), who: w.person, mark: { place: w.place }, stage: stageWord(w), over: w.finished,
        next: w.step, due: w.due, ended: w.endedAt, value: w.net,
      }))} />
    </Section>
  );
}
