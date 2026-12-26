"use client";

import { useState } from "react";
import Link from "next/link";
import { MailPlus } from "lucide-react";
import { personLeftCompany } from "@/app/actions/contacts";
import { deletePerson, restorePerson, updatePerson } from "@/app/actions/persons";
import { AuditLogEntries } from "@/components/AuditLogTab";
import { ContextTasksTab } from "@/components/ContextTasksTab";
import { Changes } from "@/components/customer/Changes";
import { CustomerBand, type OpenDeals } from "@/components/customer/CustomerBand";
import { CustomerBar } from "@/components/customer/CustomerBar";
import { CustomerMenu } from "@/components/customer/CustomerMenu";
import { EditDetails, type DetailField } from "@/components/customer/EditDetails";
import { Gone } from "@/components/customer/Gone";
import { historyOf, type HistoryItem } from "@/components/customer/history";
import { LogField } from "@/components/customer/LogField";
import t from "@/components/customer/record.module.css";
import { PersonRows } from "@/components/customer/PersonRows";
import { Timeline } from "@/components/customer/Timeline";
import { useCustomer } from "@/components/customer/useCustomer";
import { DossierTab } from "@/components/DossierTab";
import { Columns } from "@/components/frame/Columns";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { LeaveCompanyModal } from "@/components/LeaveCompanyModal";
import { LogInteractionModal } from "@/components/LogInteractionModal";
import { SendEmailModal } from "@/components/SendEmailModal";
import { TagInput } from "@/components/tags/TagInput";
import { firstPhone } from "@/lib/phone";
import { familyFirst, formatDate } from "@/lib/utils";
import type { CustomerMoney } from "@/lib/work/customer-money";
import { Conversations, type Conversation } from "./Conversations";
import { SetEmployerModal } from "./SetEmployerModal";

interface Contact {
  id: number; companyId: number; role: string | null; startedAt: string | Date | null; endedAt: string | Date | null;
  company: { id: number; name: string; city: string | null };
}

const DETAILS = [
  { key: "firstName", label: "First name", onPage: true },
  { key: "lastName", label: "Last name", onPage: true },
  { key: "phone", label: "Phone", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "linkedinUrl", label: "LinkedIn", type: "url" },
  { key: "notes", label: "Note", type: "note" },
] as const satisfies DetailField<string>[];
type Key = (typeof DETAILS)[number]["key"];

export interface PersonData extends Record<Key, string | null> {
  id: number; deletedAt?: string | Date | null; enrichment?: unknown; closenessScore?: number | null; enrichmentUpdatedAt?: string | Date | null;
}

const since = (x: Contact) => [x.role, x.endedAt ? `${x.startedAt ? `${formatDate(x.startedAt)} to` : "until"} ${formatDate(x.endedAt)}` : x.startedAt && `since ${formatDate(x.startedAt)}`].filter(Boolean).join(", ");

/** One person, wherever they work: their sales, what was said, and where they worked. */
export function PersonDetailClient({ person, contacts, interactions, tasks, conversations, initialTags, auditEntries, startAt, next, open, money, main, children }: {
  person: PersonData; contacts: Contact[]; interactions: HistoryItem[]; tasks: Parameters<typeof ContextTasksTab>[0]["tasks"]; conversations: Conversation[];
  initialTags: { id: number; name: string; color: string }[]; auditEntries: Parameters<typeof AuditLogEntries>[0]["entries"];
  /** The field the details open with: sent here to fill it in. */
  startAt?: Key;
  next?: React.ReactNode; open: OpenDeals; money: CustomerMoney | null;
  /** The main button: a new opportunity. */
  main?: React.ReactNode;
  /** Their opportunities and jobs. */
  children?: React.ReactNode;
}) {
  const job = contacts.find((x) => !x.endedAt) ?? null, before = contacts.filter((x) => x !== job);
  const x = useCustomer({ personId: person.id, companyId: job?.companyId });
  const edit = useState<Key | boolean>(startAt ?? false);
  const [modal, setModal] = useState<"log" | "mail" | "move" | "leave" | null>(null);
  const name = familyFirst(person) ?? "No name", phone = firstPhone(person.phone), gone = person.deletedAt != null;
  const close = () => { setModal(null); x.refresh(); }, startLog = () => setModal("log"), mail = () => setModal("mail");
  const remove = () => confirm(`Delete ${name}? They disappear from every list. You can restore them from their own page.`) && x.run(() => deletePerson(person.id), () => x.go("/persons"));

  return (
    <>
      <PageHeader at="/persons" named record={name} quiet={!gone && <CustomerMenu label="Person actions" remove="Delete the person" pending={x.pending} onDelete={remove} />} main={main} />
      <Sheet>
        {gone && <Gone pending={x.pending} onRestore={() => x.run(() => restorePerson(person.id))}>This person is deleted: they show in no list, and nothing can be saved on them until you restore them.</Gone>}
        <CustomerBand label="The person and the next step" name={name} next={next} phone={phone} email={person.email} open={open} money={money} onLog={gone ? undefined : startLog} onMail={gone ? undefined : mail}
          sub={job && <><Link href={`/companies/${job.companyId}`}>{job.company.name}</Link>{job.company.city && `, ${job.company.city}`}</>}
          addEmail={!gone && <button type="button" className="btn" onClick={() => edit[1]("email")}><MailPlus aria-hidden />Add email</button>} />
        <Columns label="About the person" side={(
          <>
            <Section title="Company" action={!gone && <button type="button" className="btn-text" onClick={() => setModal("move")}>{job ? "Works somewhere else now" : "Add"}</button>}>
              {contacts.length === 0 ? <p className={t.muted}>None.</p> : (
                <PersonRows rows={[...(job ? [job] : []), ...before].map((c) => ({
                  key: c.id, href: `/companies/${c.companyId}`, name: c.company.name, note: since(c),
                  actions: c === job && !gone && <button type="button" className="btn-text" onClick={() => setModal("leave")}>Left the company</button>,
                }))} />
              )}
            </Section>
            <EditDetails fields={DETAILS.map((f) => (f.key === "phone" && phone === person.phone?.trim() ? { ...f, onPage: true } : f)) as DetailField<Key>[]} edit={edit} values={Object.fromEntries(DETAILS.map((f) => [f.key, person[f.key] ?? ""])) as Record<Key, string>} locked={gone}
              // A save that changes nothing says the number shown is right (updatePerson).
              onSave={(v) => updatePerson(person.id, Object.keys(v).length > 0 ? v : { phone: person.phone ?? "", onlyConfirm: true })} />
            <Section title="Tags"><TagInput taggableType="person" taggableId={person.id} initialTags={initialTags} /></Section>
          </>
        )}>
          {x.error && <p className={t.error} role="alert">{x.error}</p>}
          {children}
          <Section title="History" count={interactions.length || null}>
            {!gone && <LogField value={x.note} onChange={x.setNote} onNote={x.addNote} pending={x.pending} />}
            <Timeline items={historyOf(interactions)} />
          </Section>
          <ContextTasksTab tasks={tasks} personId={person.id} personName={name} companyId={job?.companyId} companyName={job?.company.name} />
          {(person.enrichment != null || person.closenessScore != null) && <DossierTab enrichment={person.enrichment} closenessScore={person.closenessScore ?? null} enrichmentUpdatedAt={person.enrichmentUpdatedAt ?? null} />}
          {conversations.length > 0 && <Conversations rows={conversations} name={name} />}
          <Changes entries={auditEntries} />
        </Columns>
      </Sheet>
      {!gone && <CustomerBar phone={phone} onLog={startLog} onMail={person.email ? mail : undefined} />}

      {modal === "log" && <LogInteractionModal open defaultNotes={x.note} onSaved={() => x.setNote("")} onClose={close} personId={person.id} companyId={job?.companyId} personName={name} companyName={job?.company.name} />}
      <SendEmailModal open={modal === "mail"} onClose={close} personId={person.id} companyId={job?.companyId} defaultTo={person.email ?? undefined} contextLabel={name} />
      <SetEmployerModal open={modal === "move"} onClose={() => setModal(null)} personId={person.id} currentCompanyName={job?.company.name} />
      {modal === "leave" && job && <LeaveCompanyModal open personName={name} companyName={job.company.name} onClose={() => setModal(null)}
        onConfirm={(at) => { setModal(null); x.run(() => personLeftCompany(job.id, job.companyId, person.id, at)); }} />}
    </>
  );
}
