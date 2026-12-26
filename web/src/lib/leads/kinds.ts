// The stages of an opportunity (V2 spec 3.1, approved 2026-12-25). Every business may name and split its own stages; under the
// names sit these fixed kinds, so lists and numbers mean the same thing in every business.
// PURE. Derived from what is stored (stage, outcome, offer out). What happens after the yes is a job: lib/work/work.ts.

export const KINDS = ["new", "working", "qualified", "offer", "accepted"] as const;
export type Kind = (typeof KINDS)[number] | "lost";
export const ALL_KINDS: readonly Kind[] = [...KINDS, "lost"];
export const isKind = (s: unknown): s is Kind => (ALL_KINDS as readonly unknown[]).includes(s);

export const KIND_LABEL: Record<Kind, string> = {
  new: "New", working: "Working", qualified: "Qualified", offer: "Offer sent", accepted: "Accepted", lost: "Lost",
};

/** The sale is over: they said yes (the job goes on, on its own page) or no. */
export const isClosed = (l: { kind: Kind }): boolean => l.kind === "accepted" || l.kind === "lost";

// "recall" is not a stage: the opportunity is paused and stands where it stood (stoodAt).
const BY_STAGE: Record<string, Kind> = {
  new: "new", contacting: "working", discovery_booked: "working", recall: "working", qualified: "qualified",
  offer_sent: "offer", demo_booked: "qualified", demo_done: "qualified", ordered: "accepted", won: "accepted", lost: "lost",
}; // "ordered" is only in old rows and in the history
export const PAUSED = "recall";
/** The pause is over: its date came, or a person took it up again. Neither takes the stage away. */
export const RESUMED_EVENT = "resumed";
export const PAUSED_EVENT = "paused";
export const isWake = (event: string) => event === "recall_date_reached" || event === RESUMED_EVENT;

export interface KindFacts {
  status: string | null;
  outcome?: string | null;
  /** The customer holds a price from us for this job. */
  offerOut?: boolean;
  /** Where it stood when it was paused (stoodAt): a pause does not take a stage away, and neither does its end. */
  stood?: string | null;
}

export function kindOf(l: KindFacts): Kind {
  if (l.outcome === "lost") return "lost";
  const kept = l.stood && l.stood !== "lost" && (l.status === PAUSED || l.status === "contacting") ? l.stood : l.status;
  const kind = BY_STAGE[kept ?? "new"] ?? "new"; // a deleted stage stands at the first one, never vanishes
  // An offer that went out is the stage, whatever the call list calls it. Nobody moves it there by hand.
  return l.offerOut && kind !== "accepted" && kind !== "lost" ? "offer" : kind;
}

/** The stage and the open/won/lost field say different things: a person has to settle it, we do not guess. */
export function contradicts(l: { status: string | null; outcome: string | null }): boolean {
  const o = l.outcome ?? "open";
  return (o === "won") !== (l.status === "won") || (o === "lost") !== (l.status === "lost");
}

interface Move { fromStatus: string | null; toStatus: string; event: string; at: Date | string }
const inOrder = (history: Move[]) => [...history].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

/** The stage it had when it was paused, also after the date came and it went back on the call list. Null: not paused, or moved on since. */
export function stoodAt(history: Move[]): string | null {
  let stood: string | null = null;
  for (const h of inOrder(history)) {
    if (h.fromStatus === h.toStatus) continue;
    if (h.toStatus === PAUSED) stood ??= h.fromStatus;
    else if (!isWake(h.event)) stood = null;
  }
  return stood;
}

/** Where a paused one goes on: the stage it stood at. A demo that was only planned is off by then; before that we are still working on it. */
export function wakeStage(stood: string | null): string {
  if (stood === "demo_booked") return "qualified";
  return stood === "qualified" || stood === "offer_sent" || stood === "demo_done" ? stood : "contacting";
}

/** When the round before this one ended: older offers belong to that one. The same rule as jobStart in deal.ts. */
export function lastJobEnd(history: Move[]): Date | null {
  const end = inOrder(history).findLast((h) => h.toStatus === "lost" || (h.fromStatus === "ordered" && h.event !== "job_split" && h.toStatus !== "ordered" && h.toStatus !== "won"));
  return end ? new Date(end.at) : null;
}

/** Of the stages a lead may move to: one per kind, and not the kind it stands at. A pause is not a stage, so never one of them. */
export function kindTargets(from: Kind, stages: readonly string[]): { stage: string; kind: Kind }[] {
  const seen = new Set<Kind>([from]);
  const out: { stage: string; kind: Kind }[] = [];
  for (const stage of stages) {
    const kind = kindOf({ status: stage });
    if (stage === PAUSED || seen.has(kind)) continue;
    seen.add(kind);
    out.push({ stage, kind });
  }
  return out;
}
