import { ALL_KINDS, isClosed, KIND_LABEL, type Kind } from "@/lib/leads/kinds";
import { Board } from "./Board";

/** The whole pipeline: what it is worth, and how the opportunities spread over the stages. */
export function Pipeline({ label, counts, priced, current, href }: {
  label: string;
  counts: Record<Kind, { count: number; value: number }>;
  /** Leads that carry a price at all: says how far the sum can be trusted. */
  priced: number;
  current: Kind | null;
  href: (kind: Kind | null) => string;
}) {
  // Among the open ones nothing is accepted or lost: a "0" there would say nobody ever said yes.
  const shown = ALL_KINDS.filter((k) => !isClosed({ kind: k }) || counts[k].count > 0 || k === current);
  const total = ALL_KINDS.reduce((n, k) => n + counts[k].count, 0);
  return (
    <Board
      label={label} current={current} value={ALL_KINDS.reduce((n, k) => n + counts[k].value, 0)}
      note={`${total} ${total === 1 ? "opportunity" : "opportunities"}, ${priced} with a price`}
      stages={shown.map((k) => ({ key: k, label: KIND_LABEL[k], ...counts[k], tone: k, href: href(k === current ? null : k) }))}
    />
  );
}
