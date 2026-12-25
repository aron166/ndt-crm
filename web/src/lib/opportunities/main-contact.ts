import type { Prisma } from "@prisma/client";

// Who an opportunity belongs to at the customer, read the same way everywhere. leads.contact_id names a person AT a company; a
// private person has no company and is only in opportunity_people. PURE, no database.

/** Put it in the select of a lead next to `contact`, then pass the row through withMain(). */
export const MAIN_PERSON = {
  where: { isMain: true }, take: 1,
  select: { person: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
} satisfies Prisma.Lead$peopleArgs;

interface Main { person: { id: number } }

/** The same lead, its `contact` filled in from the main person when no company stands between them. */
export function withMain<L extends { contact?: unknown; people?: Main[] } | null>(lead: L): L {
  const person = lead?.contact ? undefined : lead?.people?.[0]?.person;
  return person ? { ...lead!, contact: { id: null, personId: person.id, role: null, email: null, phone: null, person } } : lead;
}

/** Leads whose main contact is this person / that have none yet. */
export const mainIs = (personId: number) => ({ people: { some: { personId, isMain: true } } }) satisfies Prisma.LeadWhereInput;
export const NO_MAIN = { people: { none: { isMain: true } } } satisfies Prisma.LeadWhereInput;
