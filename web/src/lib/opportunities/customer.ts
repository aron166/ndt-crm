import { familyFirst } from "@/lib/utils";

type Person = { firstName: string | null; lastName: string | null } | null | undefined;

/** PURE: what an opportunity is called on its page and in the tab: the company, else the person, else what it is about. Pass the row through withMain() first. */
export function customerName(l: { company?: { name: string } | null; contact?: { person?: Person } | null; customFields?: unknown; subject?: string | null }): string {
  const person = l.contact?.person, typed = ((l.customFields ?? {}) as Record<string, unknown>).contact_name;
  return l.company?.name || familyFirst(person) || (typeof typed === "string" && typed.trim()) || l.subject || "Unnamed";
}
