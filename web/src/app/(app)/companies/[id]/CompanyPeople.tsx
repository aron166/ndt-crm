import { MoreHorizontal } from "lucide-react";
import t from "@/components/customer/record.module.css";
import { PersonRows } from "@/components/customer/PersonRows";
import { Section } from "@/components/frame/Section";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { familyFirst, formatDate } from "@/lib/utils";

export interface Contact {
  id: number; personId: number; role: string | null; email: string | null; phone: string | null; endedAt: string | Date | null;
  person: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null };
}
export const nameOf = (x: Contact) => familyFirst(x.person) ?? "No name";

const phoneOf = (x: Contact) => x.phone ?? x.person.phone;

/** Who works there now, and who did before. */
export function CompanyPeople({ contacts, said, locked, onAdd, onLog, onLeave }: { contacts: Contact[]; /** The number on the Call button of the band: not said twice. */ said: string | null; locked: boolean; onAdd: () => void; onLog: (x: Contact) => void; onLeave: (x: Contact) => void }) {
  const now = contacts.filter((x) => !x.endedAt), before = contacts.filter((x) => x.endedAt);
  return (
    <>
      <Section title="People" count={now.length || null} action={!locked && <button type="button" className="btn-text" onClick={onAdd}>Add</button>}>
        {now.length === 0 ? <p className={t.muted}>Nobody yet.</p> : (
          <PersonRows rows={now.map((x) => ({
            key: x.id, href: `/persons/${x.personId}`, name: nameOf(x), note: x.role, phone: phoneOf(x) === said ? null : phoneOf(x), email: x.email ?? x.person.email,
            menu: !locked && (
              <DropdownMenu>
                <DropdownMenuTrigger className="btn ghost icon sm" aria-label={`More: ${nameOf(x)}`}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto min-w-52 max-w-72">
                  <DropdownMenuItem onClick={() => onLog(x)}>Log a call</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onLeave(x)}>Left the company</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          }))} />
        )}
      </Section>
      {before.length > 0 && <Section title="Worked here before" count={before.length}><PersonRows rows={before.map((x) => ({ key: x.id, href: `/persons/${x.personId}`, name: nameOf(x), note: [x.role, `until ${formatDate(x.endedAt)}`].filter(Boolean).join(", ") }))} /></Section>}
    </>
  );
}
