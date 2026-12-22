// The six stages of a sale (Áron, 2026-12-22). Every tenant may name and split its own stages; under the names sit these
// fixed kinds, so lists and numbers mean the same thing in every business.
// PURE. Derived from what is stored today (stage, outcome, sign-off, offer out): no column, no migration.

export const KINDS = ["new", "contact", "offer", "ordered", "done", "paid"] as const;
export type Kind = (typeof KINDS)[number] | "lost";
export const ALL_KINDS: readonly Kind[] = [...KINDS, "lost"];
export const isKind = (s: unknown): s is Kind => (ALL_KINDS as readonly unknown[]).includes(s);
/** Nothing more is expected from us. */
export const isClosedKind = (k: Kind): boolean => k === "paid" || k === "lost";

// PROPOSAL copy
export const KIND_LABEL: Record<Kind, string> = {
  new: "Új", contact: "Kapcsolatban", offer: "Ajánlat kint", ordered: "Megrendelve", done: "Elvégezve", paid: "Fizetve", lost: "Elveszett",
};

const BY_STAGE: Record<string, Kind> = {
  new: "new", contacting: "contact", discovery_booked: "contact", qualified: "contact", recall: "contact",
  offer_sent: "offer", demo_booked: "contact", demo_done: "contact", ordered: "ordered", won: "paid", lost: "lost",
};

export interface KindFacts {
  status: string | null;
  outcome?: string | null;
  /** The current job is signed off. */
  workDone?: boolean;
  /** The customer holds a price from us. */
  offerOut?: boolean;
}

export function kindOf(l: KindFacts): Kind {
  if (l.outcome === "lost") return "lost";
  const k = BY_STAGE[l.status ?? "new"] ?? "new"; // a deleted stage stands at the first one, never vanishes
  if (k === "ordered" && l.workDone) return "done";
  if ((l.status === "demo_booked" || l.status === "demo_done") && l.offerOut) return "offer";
  return k;
}

/** The stage and the open/won/lost field say different things: a person has to settle it, we do not guess. */
export function contradicts(l: { status: string | null; outcome: string | null }): boolean {
  const o = l.outcome ?? "open";
  return (o === "won") !== (l.status === "won") || (o === "lost") !== (l.status === "lost");
}

/** Is the CURRENT job signed off? A lead can be ordered again, and then the old sign-off does not count. */
export function workDone(history: { fromStatus: string | null; toStatus: string; event: string; at: Date }[]): boolean {
  let done = false;
  for (const h of [...history].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    if (h.event === "work_completed") done = true;
    else if (h.fromStatus !== h.toStatus) done = false;
  }
  return done;
}

/** Of the stages a lead may move to: one per kind, and not the kind it stands at. */
export function kindTargets(from: Kind, stages: readonly string[]): { stage: string; kind: Kind }[] {
  const seen = new Set<Kind>([from]);
  const out: { stage: string; kind: Kind }[] = [];
  for (const stage of stages) {
    const kind = kindOf({ status: stage });
    if (seen.has(kind)) continue;
    seen.add(kind);
    out.push({ stage, kind });
  }
  return out;
}
