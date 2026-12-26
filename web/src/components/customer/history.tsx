import { Mail, MapPin, NotebookText, Phone, Users, type LucideIcon } from "lucide-react";
import { QuietLink } from "@/components/QuietLink";
import { en } from "@/lib/en";
import { interactionDirectionLabel, interactionOutcomeLabel, interactionTypeLabel } from "@/lib/interactions";
import { callOutcomeLabel } from "@/lib/leads/outcomes";
import { familyFirst } from "@/lib/utils";
import type { TimelineEntry } from "./Timeline";

export interface HistoryItem {
  id: number; type: string | null; direction: string | null; notes: string | null; outcome: string | null; occurredAt: string | Date;
  person?: { id: number; firstName: string | null; lastName: string | null } | null;
}
const ICON: Record<string, LucideIcon> = { call: Phone, email: Mail, meeting: Users, site_visit: MapPin };

/** PURE: what was said and done with a customer, for the <Timeline>. That we called them is the usual case, so only a call from them says its direction. */
export const historyOf = (items: HistoryItem[]): TimelineEntry[] => items.map((r) => ({
  id: String(r.id), icon: ICON[r.type ?? ""] ?? NotebookText,
  title: [
    [interactionTypeLabel(r.type), r.direction === "inbound" && interactionDirectionLabel(r.direction).toLowerCase()].filter(Boolean).join(", "),
    r.outcome && en(interactionOutcomeLabel(callOutcomeLabel(r.outcome))),
  ].filter(Boolean).join(": "),
  by: r.person && <QuietLink href={`/persons/${r.person.id}`}>{familyFirst(r.person) ?? "No name"}</QuietLink>, at: r.occurredAt, body: en(r.notes),
}));
