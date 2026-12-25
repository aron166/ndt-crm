import { leadPhone } from "@/lib/leads/lead-phone";
import { firstPhone } from "@/lib/phone";

interface Someone { id?: number; email: string | null; phone: string | null }
type SaleOf<P> = Parameters<typeof leadPhone>[0] & { contact?: { personId: number; email: string | null; person?: P | null } | null };

/** Who the job is for and how to reach them, all of ONE person. The sale's own number and address (a form's, a corrected one)
 *  are of its main contact: they count only while that is still the person who said yes. PURE. */
export function whoToReach<P extends Someone>(person: (P & { id: number }) | null, sale: SaleOf<P>): { person: P | null; phone: string | null; email: string | null } {
  const main = sale.contact ?? null;
  if (person && main && main.personId !== person.id) return { person, phone: firstPhone(person.phone), email: person.email };
  const who = person ?? main?.person ?? null;
  return { person: who, phone: leadPhone(sale) ?? firstPhone(who?.phone), email: main?.email ?? who?.email ?? null };
}
