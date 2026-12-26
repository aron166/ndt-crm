"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mail, MoreHorizontal, Phone } from "lucide-react";
import { personLeftCompany } from "@/app/actions/contacts";
import { deletePerson, restorePerson, updatePerson } from "@/app/actions/persons";
import { useCan } from "@/components/access/Access";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AuditLogEntries } from "@/components/AuditLogTab";
import { ContextTasksTab } from "@/components/ContextTasksTab";
import { EditDetails, type DetailField } from "@/components/customer/EditDetails";
import { History, type HistoryItem } from "@/components/customer/History";
import c from "@/components/customer/customer.module.css";
import { DossierTab } from "@/components/DossierTab";
import { LeaveCompanyModal } from "@/components/LeaveCompanyModal";
import { LogInteractionModal } from "@/components/LogInteractionModal";
import { SendEmailModal } from "@/components/SendEmailModal";
import { TagInput } from "@/components/tags/TagInput";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { employerState } from "@/lib/persons/employer";
import { telHref } from "@/lib/phone";
import { useBusy } from "@/lib/use-busy";
import { formatDate, formatDateTime, fullName } from "@/lib/utils";
import { Fold } from "../../leads/[id]/v2/Fold";
import s from "../../leads/[id]/v2/lead2.module.css";
import { SetEmployerModal } from "./SetEmployerModal";

interface Contact {
  id: number; companyId: number; role: string | null; startedAt: string | Date | null; endedAt: string | Date | null;
  company: { id: number; name: string; city: string | null };
}
interface Conversation { id: number; channel: string; summary: string | null; startedAt: string | Date; agent: { name: string } | null; messages: { id: number; role: string; content: string }[] }

const DETAILS = [
  { key: "firstName", label: "First name" },
  { key: "lastName", label: "Last name" },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "linkedinUrl", label: "LinkedIn", type: "url" },
  { key: "notes", label: "Note", type: "note" },
] as const satisfies DetailField<string>[];
type Key = (typeof DETAILS)[number]["key"];

export interface PersonData extends Record<Key, string | null> {
  id: number; deletedAt?: string | Date | null; enrichment?: unknown; closenessScore?: number | null; enrichmentUpdatedAt?: string | Date | null;
}

export function PersonDetailClient({ person, contacts, interactions, tasks, conversations, initialTags, auditEntries, next, children }: {
  person: PersonData; contacts: Contact[]; interactions: HistoryItem[]; tasks: Parameters<typeof ContextTasksTab>[0]["tasks"]; conversations: Conversation[];
  initialTags: { id: number; name: string; color: string }[]; auditEntries: Parameters<typeof AuditLogEntries>[0]["entries"];
  next?: React.ReactNode; /** Their opportunities and jobs. */ children?: React.ReactNode;
}) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const [logging, setLogging] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const name = fullName(person.firstName, person.lastName);
  const job = contacts.find((x) => !x.endedAt) ?? null, before = contacts.filter((x) => x !== job);
  const gone = person.deletedAt != null;

  function run(work: () => Promise<{ error?: string } | void | undefined>, then: () => void) {
    setError(null);
    start(async () => {
      try {
        const res = await work();
        if (res?.error) { setError(res.error); return; }
        then();
      } catch { setError("Could not save. Try again."); }
    });
  }
  const remove = () => confirm(`Delete ${name}? They disappear from every list. You can restore them from their own page.`) && run(() => deletePerson(person.id), () => router.push("/persons"));

  return (
    <>
    <PageHeader at="/persons" record={name} />
    <Sheet pad>
    <div className={s.page}>
      {gone && (
        <div className={c.gone}>
          <span>This person is deleted: they show in no list, and nothing can be saved on them until you restore them.</span>
          <Button type="button" disabled={pending} onClick={() => run(() => restorePerson(person.id), () => router.refresh())}>Restore</Button>
        </div>
      )}

      <section className={s.top} aria-label="The person and the next step">
        <div className={s.who}>
          {!gone && canDelete && (
            <div className={s.chips}>
              <span className={s.menu}>
                <DropdownMenu>
                  <DropdownMenuTrigger className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Person actions"><MoreHorizontal size={18} /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
                    <DropdownMenuItem disabled={pending} onClick={remove}>Delete the person</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </div>
          )}
          <h2 className={s.name}>{name}</h2>
          <p className={s.sub}>{job ? <>{job.role ? `${job.role}, ` : ""}<Link href={`/companies/${job.companyId}`}>{job.company.name}</Link></> : employerState(contacts).kind === "unknown" ? "We do not know where they work now" : "Private person"}</p>
          {(person.phone || person.email) && (
            <div className={s.reach}>
              {telHref(person.phone) && <a href={telHref(person.phone)!} className={s.phone}><Phone size={16} aria-hidden />{person.phone}</a>}
              {person.email && <a href={`mailto:${person.email}`}><Mail size={16} aria-hidden />{person.email}</a>}
            </div>
          )}
          {person.notes && <p className={`${s.asked} ${s.clamp3}`}>{person.notes}</p>}
        </div>
        {error && <p className={s.error} role="alert">{error}</p>}
        {!gone && (
          <div className={s.quiet}>
            <button type="button" className={s.move} onClick={() => setLogging(true)}>Log a call or a visit</button>
            <button type="button" className={s.move} onClick={() => setMailing(true)}>Write an email</button>
          </div>
        )}
        {next}
      </section>

      <div className={s.side}>
        <div className={c.cards}>{children}</div>
        <Fold title="History" count={interactions.length} open><History items={interactions} /></Fold>
        <Fold title="Where they work" count={0} open={before.length > 0}>
          {contacts.length === 0 && <p className={s.muted}>No company yet.</p>}
          {contacts.length > 0 && (
            <ul className={c.people}>
              {[...(job ? [job] : []), ...before].map((x) => (
                <li key={x.id}>
                  <span className={c.person}>
                    <Link href={`/companies/${x.companyId}`}>{x.company.name}</Link>
                    <span>{[x.role, x.endedAt ? `${x.startedAt ? `${formatDate(x.startedAt)} to` : "until"} ${formatDate(x.endedAt)}` : x.startedAt ? `since ${formatDate(x.startedAt)}` : "now"].filter(Boolean).join(", ")}</span>
                  </span>
                  {x === job && !gone && <button type="button" className={s.linkBtn} onClick={() => setLeaving(true)}>Left the company</button>}
                </li>
              ))}
            </ul>
          )}
          {!gone && <div className={c.actions}><Button type="button" variant="outline" onClick={() => setMoving(true)}>{job ? "Works somewhere else now" : "+ Company"}</Button></div>}
        </Fold>
        <Fold title="Tasks" count={tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length}>
          <ContextTasksTab tasks={tasks} personId={person.id} personName={name} companyId={job?.companyId} companyName={job?.company.name} />
        </Fold>
        <Fold title="Details" count={0}>
          <EditDetails fields={[...DETAILS] as DetailField<Key>[]} values={Object.fromEntries(DETAILS.map((f) => [f.key, person[f.key] ?? ""])) as Record<Key, string>} locked={gone} 
            // A save that changes nothing says the number shown is right (updatePerson).
            onSave={(v) => updatePerson(person.id, Object.keys(v).length > 0 ? v : { phone: person.phone ?? "", onlyConfirm: true })} />
          <div className={s.section}><h3 className={s.h3}>Tags</h3><TagInput taggableType="person" taggableId={person.id} initialTags={initialTags} /></div>
        </Fold>
        {(person.enrichment != null || person.closenessScore != null) && (
          <Fold title="Research" count={0}><DossierTab enrichment={person.enrichment} closenessScore={person.closenessScore ?? null} enrichmentUpdatedAt={person.enrichmentUpdatedAt ?? null} emptyText="No dossier yet." /></Fold>
        )}
        {conversations.length > 0 && (
          <Fold title="Conversations with an assistant" count={conversations.length}>
            {conversations.map((v) => (
              <details key={v.id} className={c.before}>
                <summary>{[v.summary ?? v.channel, v.agent?.name, formatDateTime(v.startedAt)].filter(Boolean).join(", ")}</summary>
                {v.messages.map((m) => <p key={m.id} className={s.tlBody}><strong>{m.role === "user" ? name : v.agent?.name ?? "Assistant"}: </strong>{m.content}</p>)}
              </details>
            ))}
          </Fold>
        )}
        <Fold title="Changes" count={0}><div className={c.scroll}><AuditLogEntries entries={auditEntries} /></div></Fold>
      </div>

      {logging && <LogInteractionModal open onClose={() => { setLogging(false); router.refresh(); }} personId={person.id} companyId={job?.companyId} personName={name} companyName={job?.company.name} />}
      <SendEmailModal open={mailing} onClose={() => { setMailing(false); router.refresh(); }} personId={person.id} companyId={job?.companyId} defaultTo={person.email ?? undefined} contextLabel={name} />
      <SetEmployerModal open={moving} onClose={() => setMoving(false)} personId={person.id} currentCompanyName={job?.company.name} />
      {leaving && job && <LeaveCompanyModal open personName={name} companyName={job.company.name} onClose={() => setLeaving(false)}
        onConfirm={(at) => { setLeaving(false); run(() => personLeftCompany(job.id, job.companyId, person.id, at), () => router.refresh()); }} />}
    </div>
    </Sheet>
    </>
  );
}
