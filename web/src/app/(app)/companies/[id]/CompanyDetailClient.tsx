"use client";

import { useState } from "react";
import Link from "next/link";
import { MailPlus } from "lucide-react";
import { deleteCompany, geocodeCompany, restoreCompany, updateCompany } from "@/app/actions/companies";
import { personLeftCompany } from "@/app/actions/contacts";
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
import { Timeline } from "@/components/customer/Timeline";
import { useCustomer } from "@/components/customer/useCustomer";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { LeaveCompanyModal } from "@/components/LeaveCompanyModal";
import { LogInteractionModal } from "@/components/LogInteractionModal";
import { SendEmailModal } from "@/components/SendEmailModal";
import { TagInput } from "@/components/tags/TagInput";
import type { AttrRow } from "@/lib/companies/attributes";
import { firstPhone } from "@/lib/phone";
import { formatDate, formatDateTime } from "@/lib/utils";
import type { CustomerMoney } from "@/lib/work/customer-money";
import { AddContactModal } from "./AddContactModal";
import { CompanyPeople, nameOf, type Contact } from "./CompanyPeople";
import { DETAILS, type CompanyData, type DetailKey } from "./profile";
import { Research } from "./Research";

interface AppEvent { id: number; sourceApp: string; eventType: string; createdAt: string | Date; agent: { name: string } | null }

/** One company with everything we have on it and did with it. */
export function CompanyDetailClient({ company, contacts, interactions, tasks, appEvents, initialTags, auditEntries, attributes, maps, next, own, open, money, main, children }: {
  company: CompanyData; contacts: Contact[]; interactions: HistoryItem[]; tasks: Parameters<typeof ContextTasksTab>[0]["tasks"]; appEvents: AppEvent[];
  initialTags: { id: number; name: string; color: string }[]; auditEntries: Parameters<typeof AuditLogEntries>[0]["entries"]; attributes: AttrRow[];
  /** Google Maps is connected: an address can be placed, so bookings near each other are seen. */
  maps?: boolean;
  next?: React.ReactNode; own?: React.ReactNode; open: OpenDeals; money: CustomerMoney | null;
  /** The main button: a new opportunity. */
  main?: React.ReactNode;
  /** Its opportunities and jobs. */
  children?: React.ReactNode;
}) {
  const x = useCustomer({ companyId: company.id });
  const [log, setLog] = useState<Contact | "company" | null>(null);
  const [modal, setModal] = useState<"mail" | "person" | null>(null);
  const [leaving, setLeaving] = useState<Contact | null>(null);
  const first = contacts.find((c) => !c.endedAt) ?? null;
  const phone = first && firstPhone(first.phone ?? first.person.phone), email = first && (first.email ?? first.person.email);
  const gone = company.deletedAt != null, placed = company.lat != null && company.lng != null;
  const startLog = () => setLog(first ?? "company"), mail = () => setModal("mail"), close = () => { setModal(null); x.refresh(); };
  const remove = () => confirm(`Delete the company "${company.name}"? It disappears from every list. You can restore it from its own page.`) && x.run(() => deleteCompany(company.id), () => x.go("/companies"));

  return (
    <>
      <PageHeader at="/companies" named record={company.name} quiet={!gone && <CustomerMenu label="Company actions" remove="Delete the company" pending={x.pending} onDelete={remove} />} main={main} />
      <Sheet>
        {gone && <Gone pending={x.pending} onRestore={() => x.run(() => restoreCompany(company.id))}>This company is deleted: it shows in no list, and nothing can be saved on it until you restore it.</Gone>}
        <CustomerBand label="The company and the next step" name={company.name} next={next} phone={phone} email={email} open={open} money={money} onLog={gone ? undefined : startLog} onMail={gone ? undefined : mail}
          sub={[first && nameOf(first), company.city].filter(Boolean).join(", ")}
          addEmail={!gone && first && <Link href={`/persons/${first.personId}?edit=email`} className="btn"><MailPlus aria-hidden />Add email</Link>} />
        <Columns label="About the company" side={(
          <>
            <CompanyPeople contacts={contacts} said={phone} locked={gone} onAdd={() => setModal("person")} onLog={setLog} onLeave={setLeaving} />
            <EditDetails fields={DETAILS.map((f) => (f.key === "city" ? { ...f, onPage: true } : f)) as DetailField<DetailKey>[]} values={Object.fromEntries(DETAILS.map((f) => [f.key, company[f.key] ?? ""])) as Record<DetailKey, string>} locked={gone} onSave={async (v) => (Object.keys(v).length > 0 ? updateCompany(company.id, v) : undefined)}>
              {(placed || (maps && !gone)) && (
                <Fact label="Map">
                  {placed && <><a href={`https://www.google.com/maps?q=${company.lat},${company.lng}`} target="_blank" rel="noopener noreferrer">Open</a>{" "}</>}
                  {maps && !gone && <button type="button" className="btn-text" disabled={x.pending} onClick={() => x.run(() => geocodeCompany(company.id))}>{placed ? "Find it again" : "Find the address"}</button>}
                </Fact>
              )}
              <Fact label="Added">{formatDate(company.createdAt)}</Fact>
            </EditDetails>
            {own}
            <Section title="Tags"><TagInput taggableType="company" taggableId={company.id} initialTags={initialTags} /></Section>
          </>
        )}>
          {x.error && <p className={t.error} role="alert">{x.error}</p>}
          {children}
          <Section title="History" count={interactions.length || null}>
            {!gone && <LogField value={x.note} onChange={x.setNote} onNote={x.addNote} pending={x.pending} />}
            <Timeline items={historyOf(interactions)} />
          </Section>
          <ContextTasksTab tasks={tasks} companyId={company.id} companyName={company.name} />
          <Research company={company} attributes={attributes} />
          <Changes entries={auditEntries}>
            {appEvents.length > 0 && <Facts>{appEvents.map((e) => <Fact key={e.id} label={e.agent?.name ?? e.sourceApp}>{e.eventType}, {formatDateTime(e.createdAt)}</Fact>)}</Facts>}
          </Changes>
        </Columns>
      </Sheet>
      {!gone && <CustomerBar phone={phone} onLog={startLog} onMail={email ? mail : undefined} />}

      {log && <LogInteractionModal open defaultNotes={x.note} onSaved={() => x.setNote("")} onClose={() => { setLog(null); x.refresh(); }} companyId={company.id} personId={log === "company" ? null : log.personId} companyName={company.name} personName={log === "company" ? undefined : nameOf(log)} />}
      <SendEmailModal open={modal === "mail"} onClose={close} companyId={company.id} personId={first?.personId} defaultTo={email ?? undefined} contextLabel={company.name} />
      <AddContactModal open={modal === "person"} onClose={close} companyId={company.id} />
      {leaving && <LeaveCompanyModal open personName={nameOf(leaving)} companyName={company.name} onClose={() => setLeaving(null)}
        onConfirm={(at) => { const c = leaving; setLeaving(null); x.run(() => personLeftCompany(c.id, company.id, c.personId, at)); }} />}
    </>
  );
}
