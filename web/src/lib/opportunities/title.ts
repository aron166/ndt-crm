import { en } from "@/lib/en";

/** What an opportunity is about, in a few words. A form's own code ("service_concrete") is not a title. */
export function titleOf(l: { subject?: string | null; serviceInterest?: string | null }): string | null {
  const text = [l.subject, l.serviceInterest].map((t) => t?.trim()).find((t) => t && !/^[a-z0-9]+(_[a-z0-9]+)+$/.test(t));
  return text ? en(text) : null;
}
