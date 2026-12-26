import { en } from "@/lib/en";
import { KIND_LABEL, kindOf, PAUSED, type Kind } from "@/lib/leads/kinds";
import { isRetired, type LeadTransition } from "@/lib/leads/lifecycle";
import { displayScriptText, isPlaceholderText } from "@/lib/leads/placeholder";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import type { LeadRow } from "../table/rows";

// PURE: the board has the stages of the list as columns. The finer stages of the business stand on the card as a word.

export interface CardMove { stage: string; kind: Kind; label: string }

/** Where a card may go: what the rules of the business allow from its stage. Accepting is done with the offer, a pause needs its date. */
export function movesOf(r: Pick<LeadRow, "status" | "kind">, stages: LeadStatusDef[], table: readonly LeadTransition[]): CardMove[] {
  const from = r.status ?? "new";
  if (r.kind === "accepted") return [];
  return stages
    .filter((s) => s.key !== from && s.key !== PAUSED && table.some((t) => t.from === from && t.to === s.key && !isRetired(t)) && (s.key !== "offer_sent" || r.kind === "offer"))
    .map((s) => ({ stage: s.key, kind: kindOf({ status: s.key }), label: en(s.label) }));
}

/** The small word on a card, when the head of its column does not say it already. */
export function wordOf(r: Pick<LeadRow, "status" | "kind" | "paused" | "conflict" | "saidNo">, stages: LeadStatusDef[]): string | null {
  if (r.conflict) return "Check the stage";
  if (r.saidNo) return "Said no?";
  if (r.paused) return "Paused";
  const label = en(stages.find((s) => s.key === r.status)?.label);
  return label && label !== KIND_LABEL[r.kind] ? label : null;
}

/** What the business wrote about the stages of a column. */
export const aboutOf = (kind: Kind, stages: LeadStatusDef[]): { label: string; text: string }[] =>
  stages.filter((s) => s.key !== PAUSED && kindOf({ status: s.key }) === kind && s.description && !isPlaceholderText(s.description))
    .map((s) => ({ label: en(s.label), text: displayScriptText(s.description!) }));
