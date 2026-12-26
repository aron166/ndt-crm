"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { addNewPersonToOpportunity, removeOpportunityPerson, setMainContact, setOpportunityPerson } from "@/app/actions/opportunities";
import { InPage } from "@/components/customer/InPage";
import { EntitySearch } from "@/components/EntitySearch";
import { Section } from "@/components/frame/Section";
import { Input } from "@/components/ui/input";
import type { PersonOn } from "@/lib/opportunities/people";
import { canBeMain, PERSON_ROLES, PERSON_ROLE_LABEL, type PersonRole } from "@/lib/opportunities/roles";
import { telHref } from "@/lib/phone";
import { useBusy } from "@/lib/use-busy";
import p from "./people.module.css";

export interface Colleague { id: number; name: string; title: string | null }
type Result = { success: true } | { error: string };

function Roles({ roles, who, disabled, onChange }: { roles: PersonRole[]; who: string; disabled: boolean; onChange: (roles: PersonRole[]) => void }) {
  return (
    <div className={p.roles} role="group" aria-label={`What ${who} is in it`}>
      {PERSON_ROLES.map((r) => {
        const on = roles.includes(r);
        return <button key={r} type="button" className={p.role} aria-pressed={on} disabled={disabled} onClick={() => onChange(on ? roles.filter((x) => x !== r) : [...roles, r])}>{on && <Check size={14} aria-hidden />}{PERSON_ROLE_LABEL[r]}</button>;
      })}
    </div>
  );
}

/** Who is on the customer's side: the main contact first, what each of them is in it, and the way to add one. */
export function People({ leadId, people, said, colleagues, company }: { leadId: number; people: PersonOn[]; /** The number on the Call button of the band: not said twice. */ said: string | null; colleagues: Colleague[]; company: string | null }) {
  const [pending, start] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<"known" | "new" | null>(null);
  const [picked, setPicked] = useState<{ id: number; label: string } | null>(null);
  const [roles, setRoles] = useState<PersonRole[]>(people.length === 0 ? ["asked"] : []);

  const done = () => { setAdding(null); setPicked(null); setRoles([]); }, cancel = () => { done(); setError(null); };
  function run(write: () => Promise<Result>, after?: () => void) {
    setError(null);
    start(async () => {
      try {
        const res = await write();
        if ("error" in res) { setError(res.error); return; }
        after?.(); // the save itself brings the fresh page; a second refresh beside it can leave the page waiting for ever
      } catch { setError("Could not save. Try again."); }
    });
  }
  function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (adding === "known") {
      if (!picked) { setError("Choose a person"); return; }
      run(() => setOpportunityPerson(leadId, picked.id, roles), done);
      return;
    }
    const fd = new FormData(e.currentTarget);
    const v = (k: string) => String(fd.get(k) ?? "");
    run(() => addNewPersonToOpportunity(leadId, { firstName: v("firstName"), lastName: v("lastName"), phone: v("phone"), email: v("email"), title: v("title"), roles }), done);
  }

  const open = (how: "known" | "new", who?: { id: number; label: string }) => { setError(null); setPicked(who ?? null); setAdding(how); };

  return (
    <Section title="People" count={people.length > 1 ? people.length : null} action={!adding && <button type="button" className="btn-text" onClick={() => open("known")}>Add</button>}>
      {people.length === 0 && !adding && <p className={p.none}>Nobody is named yet.</p>}
      {people.length > 0 && (
        <ul className={p.list}>
          {people.map((x) => (
            <li key={x.personId} className={p.person}>
              <div className={p.line}>
                <Link href={`/persons/${x.personId}`} className={p.name}>{x.name}</Link>
                {x.isMain ? <span className={p.muted}>Main contact</span> : (
                  <span className={p.do}>
                    {canBeMain(x.roles) && <button type="button" className="btn-text" disabled={pending} onClick={() => run(() => setMainContact(leadId, x.personId))}>Make main contact</button>}
                    <button type="button" className="btn ghost icon sm" aria-label={`Remove ${x.name}`} disabled={pending} onClick={() => run(() => removeOpportunityPerson(leadId, x.personId))}><X aria-hidden /></button>
                  </span>
                )}
              </div>
              {(x.title || (x.phone && x.phone !== said)) && (
                <div className={p.line}>
                  {x.title && <span className={p.muted}>{x.title}</span>}
                  {x.phone !== said && (telHref(x.phone) ? <a href={telHref(x.phone)!} className={p.link}>{x.phone}</a> : x.phone && <span className={p.muted}>{x.phone}</span>)}
                </div>
              )}
              {x.email && <a href={`mailto:${x.email}`} className={p.link}>{x.email}</a>}
              <Roles roles={x.roles} who={x.name} disabled={pending} onChange={(next) => run(() => setOpportunityPerson(leadId, x.personId, next))} />
            </li>
          ))}
        </ul>
      )}
      {error && <p className={p.error} role="alert">{error}</p>}

      {adding ? (
        <InPage label="Add a person" busy={pending} onClose={cancel}>
          <form className={p.form} onSubmit={add}>
            {adding === "known" ? (
              <EntitySearch endpoint="/api/search/persons" placeholder="Search by name, email or company" value={picked} onChange={setPicked} />
            ) : (
              <>
                <Input name="lastName" placeholder="Last name" aria-label="Last name" autoFocus autoComplete="off" />
                <Input name="firstName" placeholder="First name" aria-label="First name" autoComplete="off" />
                <Input name="phone" type="tel" placeholder="Phone" aria-label="Phone" autoComplete="off" />
                <Input name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="off" />
                {company && <Input name="title" placeholder={`Job at ${company}`} aria-label={`Job at ${company}`} autoComplete="off" />}
              </>
            )}
            <Roles roles={roles} who="this person" disabled={pending} onChange={setRoles} />
            <div className={p.end}>
              <button type="submit" className="btn primary" disabled={pending || roles.length === 0}>{pending ? "Saving…" : "Add"}</button>
              <button type="button" className="btn" data-close disabled={pending} onClick={cancel}>Cancel</button>
              <button type="button" className="btn-text" onClick={() => open(adding === "known" ? "new" : "known")}>{adding === "known" ? "Somebody new" : "Somebody in the CRM"}</button>
            </div>
          </form>
        </InPage>
      ) : colleagues.length > 0 && (
        <ul className={p.list} aria-label="Also work there">
          {colleagues.slice(0, 4).map((c) => (
            <li key={c.id} className={p.person}>
              <div className={p.line}>
                <Link href={`/persons/${c.id}`} className={p.name}>{c.name}</Link>
                <button type="button" className="btn-text" aria-label={`Add ${c.name} to this`} onClick={() => open("known", { id: c.id, label: c.name })}>Add to this</button>
              </div>
              {c.title && <span className={p.muted}>{c.title}</span>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
