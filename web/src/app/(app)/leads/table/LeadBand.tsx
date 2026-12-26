import { StageBand } from "@/components/pipeline/StageBand";
import { weekOf } from "@/components/pipeline/week";
import { ALL_KINDS, isClosed, KIND_LABEL } from "@/lib/leads/kinds";
import { inScope, perKind, tableHref, type LeadRow, type Show, type TableQuery } from "./rows";

const LABEL: Record<Show, string> = { open: "Open pipeline", today: "Due", check: "To check", closed: "Closed", all: "All opportunities" };

/** What the list is worth, by stage and by day. Every number is what the list shows after a tap on it. */
export function LeadBand({ rows, query, now }: { rows: LeadRow[]; query: TableQuery; now: Date }) {
  const scope = inScope(rows, query, now), counts = perKind(scope);
  const priced = scope.filter((r) => r.value != null).length;
  // Among the open ones nothing is accepted or lost: a "0" there would say nobody ever said yes.
  const kinds = ALL_KINDS.filter((k) => (query.show !== "closed" && !isClosed({ kind: k })) || counts[k].count > 0 || k === query.kind);
  // The days are those of the open list, of one stage when one is picked there.
  const kind = query.kind && !isClosed({ kind: query.kind }) ? query.kind : null;
  const open = inScope(rows, { ...query, show: "open", day: null }, now).filter((r) => !kind || r.kind === kind);
  return (
    <StageBand
      label={LABEL[query.show]} value={ALL_KINDS.reduce((n, k) => n + counts[k].value, 0)}
      note={priced === scope.length ? `${scope.length} ${scope.length === 1 ? "opportunity" : "opportunities"}` : `${priced} of ${scope.length} have a price`}
      stage={query.kind} day={query.day}
      stages={kinds.map((k) => ({ key: k, label: KIND_LABEL[k], ...counts[k], tone: k, href: tableHref(query, { kind: k === query.kind ? null : k }) }))}
      days={query.lead == null && query.show !== "closed" ? weekOf(open.map((r) => r.nextDue), now).map((d) => ({ ...d, href: tableHref(query, { show: "open", kind, day: d.key === query.day ? null : d.key }) })) : undefined}
    />
  );
}
