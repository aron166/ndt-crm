import { ArrowRight, CalendarCheck, CalendarClock, FileCheck, FileText, Inbox, Mail, NotebookText, Phone, type LucideIcon } from "lucide-react";
import type { TimelineItem, TimelineKind } from "@/lib/leads/timeline";

export const KIND_ICON: Record<TimelineKind, LucideIcon> = {
  call: Phone, email: Mail, note: NotebookText, stage: ArrowRight, booking: CalendarCheck, task: CalendarClock, offer: FileText, document: FileCheck, form: Inbox,
};

/** PURE: who did it. That a call went out is the usual case and not said; that it came in is. */
export const whoIn = (meta: TimelineItem["meta"]): string | null => meta?.split(" · ").filter((x) => x !== "Outbound").join(", ") || null;
