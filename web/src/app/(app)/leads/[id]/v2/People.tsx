"use client";

import { useState } from "react";
import Link from "next/link";
import { Phone, X } from "lucide-react";
import { addNewPersonToOpportunity, removeOpportunityPerson, setMainContact, setOpportunityPerson } from "@/app/actions/opportunities";
import { EntitySearch } from "@/components/EntitySearch";
import { Button } from "@/components/ui/button";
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
        return <button key={r} type="button" className={p.role} aria-pressed={on} disabled={disabled} onClick={() => onChange(on ? roles.filter((x) => x !== r) : [...roles, r])}>{PERSON_ROLE_LABEL[r]}</button>;
      })}
    </div>
  );
}

/** Who is on the customer's side: the main contact first, what each of them is in it, and the way to add one. */
export function People({ leadId, people, colleagues, company }: { leadId: number; people: PersonOn[]; colleagues: Colleague[]; company: string | null }) {
  const [pending, start] = useBusy();
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<"known" | "new" | null>(null);
  const [picked, setPicked] = useState<{ id: number; label: string } | null>(null);
  const [roles, setRoles] = useState<PersonRole[]>(people.length === 0 ? ["asked"] : []);

  const done = () => { setAdding(null); setPicked(null); setRoles([]); };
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

  return (
    <div className={p.people}>
      {people.length === 0 && <p className={p.muted}>Nobody is named yet. Add the person who asked or decides: they become the main contact.</p>}
      {people.length > 0 && (
        <ul className={p.list}>
          {people.map((x) => (
            <li key={x.personId} className={p.person}>
              <div className={p.line}>
                <Link href={`/persons/${x.personId}`} className={p.name}>{x.name}</Link>
                {x.isMain ? <span className={p.main}>Main contact</span> : canBeMain(x.roles) && (
                  <button type="button" className={p.text} disabled={pending} onClick={() => run(() => setMainContact(leadId, x.personId))}>Make main contact</button>
                )}
                {!x.isMain && <button type="button" className={p.remove} aria-label={`Remove ${x.name}`} disabled={pending} onClick={() => run(() => removeOpportunityPerson(leadId, x.personId))}><X size={16} aria-hidden /></button>}
              </div>
              {(x.title || x.phone || x.email) && (
                <p className={p.muted}>
                  {x.title && <span>{x.title}</span>}
                  {telHref(x.phone) ? <a href={telHref(x.phone)!}><Phone size={14} aria-hidden />{x.phone}</a> : x.email && <span>{x.email}</span>}
                </p>
              )}
              <Roles roles={x.roles} who={x.name} disabled={pending} onChange={(next) => run(() => setOpportunityPerson(leadId, x.personId, next))} />
            </li>
          ))}
        </ul>
      )}
      {error && <p className={p.error} role="alert">{error}</p>}

      {adding ? (
        <form className={p.form} onSubmit={add}>
          {adding === "known" ? (
            <EntitySearch endpoint="/api/search/persons" placeholder="Search by name, email or company" value={picked} onChange={setPicked} />
          ) : (
            <div className={p.fields}>
              <Input name="lastName" placeholder="Last name" aria-label="Last name" autoFocus autoComplete="off" />
              <Input name="firstName" placeholder="First name" aria-label="First name" autoComplete="off" />
              <Input name="phone" type="tel" placeholder="Phone" aria-label="Phone" autoComplete="off" />
              <Input name="email" type="email" placeholder="Email" aria-label="Email" autoComplete="off" />
              {company && <Input name="title" placeholder={`Job at ${company}`} aria-label={`Job at ${company}`} autoComplete="off" />}
            </div>
          )}
          <Roles roles={roles} who="this person" disabled={pending} onChange={setRoles} />
          <div className={p.end}>
            <Button type="submit" disabled={pending || roles.length === 0}>{pending ? "Saving…" : "Add"}</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={() => { done(); setError(null); }}>Cancel</Button>
            <button type="button" className={p.text} onClick={() => { setError(null); setPicked(null); setAdding(adding === "known" ? "new" : "known"); }}>{adding === "known" ? "Somebody new" : "Somebody in the CRM"}</button>
          </div>
        </form>
      ) : (
        <div className={p.picks}>
          {colleagues.slice(0, 4).map((c) => (
            <button key={c.id} type="button" className={p.pick} onClick={() => { setError(null); setPicked({ id: c.id, label: c.name }); setAdding("known"); }}>
              + {c.name}{c.title && <span>, {c.title}</span>}
            </button>
          ))}
          <button type="button" className={p.pick} onClick={() => { setError(null); setAdding("known"); }}>+ Add a person</button>
        </div>
      )}
    </div>
  );
}
