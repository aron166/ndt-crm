"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Globe, Mail, MoreHorizontal, Phone } from "lucide-react";
import { deleteCompany, geocodeCompany, restoreCompany, updateCompany } from "@/app/actions/companies";
import { personLeftCompany } from "@/app/actions/contacts";
import { useCan } from "@/components/access/Access";
import { PageHeader } from "@/components/frame/PageHeader";
import { Sheet } from "@/components/frame/Sheet";
import { AuditLogEntries } from "@/components/AuditLogTab";
import { ContextTasksTab } from "@/components/ContextTasksTab";
import { EditDetails, FactRow, type DetailField } from "@/components/customer/EditDetails";
import { History, type HistoryItem } from "@/components/customer/History";
import c from "@/components/customer/customer.module.css";
import { DossierTab } from "@/components/DossierTab";
import { LeaveCompanyModal } from "@/components/LeaveCompanyModal";
import { LogInteractionModal } from "@/components/LogInteractionModal";
import { SendEmailModal } from "@/components/SendEmailModal";
import { TagInput } from "@/components/tags/TagInput";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { COMPANY_ATTR_DEFS, type AttrRow } from "@/lib/companies/attributes";
import { telHref } from "@/lib/phone";
import { useBusy } from "@/lib/use-busy";
import { formatDate, formatDateTime, fullName } from "@/lib/utils";
import { Fold } from "../../leads/[id]/v2/Fold";
import s from "../../leads/[id]/v2/lead2.module.css";
import { AddContactModal } from "./AddContactModal";
import { CompanyMetadataTab } from "./CompanyMetadataTab";

interface Contact {
  id: number; personId: number; role: string | null; email: string | null; phone: string | null; endedAt: string | Date | null;
  person: { firstName: string | null; lastName: string | null; email: string | null; phone: string | null };
}
interface AppEvent { id: number; sourceApp: string; eventType: string; createdAt: string | Date; agent: { name: string } | null }

const DETAILS = [
  { key: "name", label: "Name", required: true },
  { key: "vatNumber", label: "Tax number" },
  { key: "website", label: "Website", type: "url" },
  { key: "zipCode", label: "Postcode" },
  { key: "city", label: "Town" },
  { key: "address", label: "Address" },
  { key: "county", label: "County" },
  { key: "country", label: "Country" },
  { key: "accountType", label: "What they are to us", options: COMPANY_ATTR_DEFS.account_type.options },
  { key: "status", label: "Status", options: COMPANY_ATTR_DEFS.status.options },
  { key: "pipelineStatus", label: "Where the calling stands", options: ["In the bin", "Not called", "No answer", "Interested", "Not needed", "Wants it", "Pending", "Lost", "Won"].map((label, i) => ({ value: String(i), label })) },
] as const satisfies DetailField<string>[];
type Key = (typeof DETAILS)[number]["key"];

export interface CompanyData extends Record<Exclude<Key, "name">, string | null> {
  id: number; name: string; linkedinUrl: string | null; leadSource: string | null; industryEn: string | null; teaorCode: string | null; teaorDescription: string | null; scopeOfActivity: string | null;
  siteZip: string | null; siteCity: string | null; siteStreet: string | null;
  ndtMethods: string[]; productAreas: string[]; materials: string[]; products: string[];
  inspectionFrequency: string | null; hasInternalLab: boolean | null; isPedCompliant: boolean | null;
  competitor1: string | null; competitor2: string | null; competitor3: string | null;
  revenue2022: bigint | null; revenue2023: bigint | null; revenue2024: bigint | null; lat: number | null; lng: number | null;
  createdAt: string | Date; deletedAt?: string | Date | null;
  enrichment?: unknown; closenessScore?: number | null; enrichmentUpdatedAt?: string | Date | null;
}

const PRODUCT_AREA: Record<string, string> = { w: "Welding", wp: "Weld preparation", f: "Manufacturing", c: "Casting", t: "Testing", p: "Pressure equipment" };
const MATERIAL: Record<string, string> = { Fe: "Steel", Al: "Aluminium", Cu: "Copper", AM: "Additive" };

/** What research found about the company: only what there is. */
function profileOf(co: CompanyData): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ["What they do", co.scopeOfActivity], ["Industry", co.industryEn], [`TEÁOR ${co.teaorCode ?? ""}`.trim(), co.teaorDescription],
    ["Site", [co.siteZip, co.siteCity, co.siteStreet].filter(Boolean).join(", ")],
    ["NDT methods", co.ndtMethods.join(", ")], ["Product areas", co.productAreas.map((x) => PRODUCT_AREA[x] ?? x).join(", ")],
    ["Materials", co.materials.map((x) => MATERIAL[x] ?? x).join(", ")], ["Products", co.products.join(", ")],
    ["How often they inspect", co.inspectionFrequency], ["Own lab", co.hasInternalLab == null ? null : co.hasInternalLab ? "Yes" : "No"], ["PED", co.isPedCompliant == null ? null : co.isPedCompliant ? "Yes" : "No"],
    ["Competitors", [co.competitor1, co.competitor2, co.competitor3].filter(Boolean).join(", ")], ["Came from", co.leadSource],
    ["Turnover", ([[2022, co.revenue2022], [2023, co.revenue2023], [2024, co.revenue2024]] as const).filter(([, v]) => v).map(([y, v]) => `${y}: ${new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(Number(v))}`).join(", ")],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1]));
}

export function CompanyDetailClient({ company, contacts, interactions, tasks, appEvents, initialTags, auditEntries, attributes, maps, next, own, children }: {
  company: CompanyData; contacts: Contact[]; interactions: HistoryItem[]; tasks: Parameters<typeof ContextTasksTab>[0]["tasks"]; appEvents: AppEvent[];
  initialTags: { id: number; name: string; color: string }[]; auditEntries: Parameters<typeof AuditLogEntries>[0]["entries"]; attributes: AttrRow[];
  /** Google Maps is connected: an address can be placed, so bookings near each other are seen. */ maps?: boolean;
  next?: React.ReactNode; own?: React.ReactNode; /** Its opportunities and jobs. */ children?: React.ReactNode;
}) {
  const router = useRouter();
  const canDelete = useCan("records.delete");
  const [log, setLog] = useState<Contact | "company" | null>(null);
  const [mailing, setMailing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState<Contact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const now = contacts.filter((x) => !x.endedAt), before = contacts.filter((x) => x.endedAt);
  const first = now[0] ?? null;
  const phone = first && (first.phone ?? first.person.phone), email = first && (first.email ?? first.person.email);
  const nameOf = (x: Contact) => fullName(x.person.firstName, x.person.lastName);
  const gone = company.deletedAt != null;
  const site = company.website && (/^https?:/i.test(company.website) ? company.website : `https://${company.website}`);
  const profile = profileOf(company);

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
  const remove = () => confirm(`Delete the company "${company.name}"? It disappears from every list. You can restore it from its own page.`) && run(() => deleteCompany(company.id), () => router.push("/companies"));

  return (
    <>
    <PageHeader at="/companies" record={company.name} />
    <Sheet pad>
    <div className={s.page}>
      {gone && (
        <div className={c.gone}>
          <span>This company is deleted: it shows in no list, and nothing can be saved on it until you restore it.</span>
          <Button type="button" disabled={pending} onClick={() => run(() => restoreCompany(company.id), () => router.refresh())}>Restore</Button>
        </div>
      )}

      <section className={s.top} aria-label="The company and the next step">
        <div className={s.who}>
          {!gone && canDelete && (
            <div className={s.chips}>
              <span className={s.menu}>
                <DropdownMenu>
                  <DropdownMenuTrigger className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Company actions"><MoreHorizontal size={18} /></DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
                    <DropdownMenuItem disabled={pending} onClick={remove}>Delete the company</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </div>
          )}
          <h2 className={s.name}>{company.name}</h2>
          <p className={s.sub}>{[company.zipCode, company.city, company.address].filter(Boolean).join(", ")}</p>
          {(first || site) && (
            <div className={s.reach}>
              {telHref(phone) && <a href={telHref(phone)!} className={s.phone}><Phone size={16} aria-hidden />{phone}</a>}
              {email && <a href={`mailto:${email}`}><Mail size={16} aria-hidden />{email}</a>}
              {site && <a href={site} target="_blank" rel="noopener noreferrer"><Globe size={16} aria-hidden />{site.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "")}</a>}
            </div>
          )}
          {first && <p className={s.last}>{[nameOf(first), first.role].filter(Boolean).join(", ")}</p>}
        </div>
        {error && <p className={s.error} role="alert">{error}</p>}
        {!gone && (
          <div className={s.quiet}>
            <button type="button" className={s.move} onClick={() => setLog(first ?? "company")}>Log a call or a visit</button>
            <button type="button" className={s.move} onClick={() => setMailing(true)}>Write an email</button>
          </div>
        )}
        {next}
      </section>

      <div className={s.side}>
        <div className={c.cards}>{children}</div>
        <Fold title="People" count={now.length} open>
          {now.length === 0 && <p className={s.muted}>Nobody yet. Add the person you talk to.</p>}
          {now.length > 0 && (
            <ul className={c.people}>
              {now.map((x) => {
                const tel = x.phone ?? x.person.phone, mail = x.email ?? x.person.email;
                return (
                  <li key={x.id}>
                    <span className={c.person}>
                      <Link href={`/persons/${x.personId}`}>{nameOf(x)}</Link>
                      {x.role && <span>{x.role}</span>}
                      {telHref(tel) ? <a href={telHref(tel)!}>{tel}</a> : tel && <span>{tel}</span>}
                      {mail && <a href={`mailto:${mail}`}>{mail}</a>}
                    </span>
                    {!gone && <button type="button" className={s.linkBtn} aria-label={`Log a call or a visit with ${nameOf(x)}`} onClick={() => setLog(x)}>Log</button>}
                    {!gone && <button type="button" className={s.linkBtn} aria-label={`${nameOf(x)} left the company`} onClick={() => setLeaving(x)}>Left the company</button>}
                  </li>
                );
              })}
            </ul>
          )}
          {!gone && <div className={c.actions}><Button type="button" variant="outline" onClick={() => setAdding(true)}>+ Person</Button></div>}
          {before.length > 0 && (
            <details className={c.before}>
              <summary>Worked here before: {before.length}</summary>
              <ul className={c.people}>{before.map((x) => <li key={x.id}><span className={c.person}><Link href={`/persons/${x.personId}`}>{nameOf(x)}</Link><span>{[x.role, `until ${formatDate(x.endedAt)}`].filter(Boolean).join(", ")}</span></span></li>)}</ul>
            </details>
          )}
        </Fold>
        {own && <Fold title="Your fields" count={0} open>{own}</Fold>}
        <Fold title="History" count={interactions.length} open><History items={interactions} /></Fold>
        <Fold title="Tasks" count={tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length}><ContextTasksTab tasks={tasks} companyId={company.id} companyName={company.name} /></Fold>
        <Fold title="Details" count={0}>
          <EditDetails fields={[...DETAILS] as DetailField<Key>[]} values={Object.fromEntries(DETAILS.map((f) => [f.key, company[f.key] ?? ""])) as Record<Key, string>} locked={gone} onSave={async (v) => (Object.keys(v).length > 0 ? updateCompany(company.id, v) : undefined)} />
          {(company.lat != null && company.lng != null) || (maps && !gone) ? (
            <p className={s.last}>
              {company.lat != null && company.lng != null && <a href={`https://www.google.com/maps?q=${company.lat},${company.lng}`} target="_blank" rel="noopener noreferrer">On the map</a>}{" "}
              {maps && !gone && <button type="button" className={s.linkBtn} disabled={pending} onClick={() => run(() => geocodeCompany(company.id), () => router.refresh())}>{company.lat == null ? "Find the address on the map" : "Find it again"}</button>}
            </p>
          ) : null}
          <div className={s.section}><h3 className={s.h3}>Tags</h3><TagInput taggableType="company" taggableId={company.id} initialTags={initialTags} /></div>
        </Fold>
        <Fold title="Research" count={0}>
          {profile.length > 0 && <dl className={c.facts}>{profile.map(([label, value]) => <FactRow key={label} label={label}>{value}</FactRow>)}</dl>}
          {company.linkedinUrl && <p className={s.last}><a href={/^https?:/i.test(company.linkedinUrl) ? company.linkedinUrl : `https://${company.linkedinUrl}`} target="_blank" rel="noopener noreferrer">LinkedIn</a></p>}
          {(company.enrichment != null || company.closenessScore != null) && <DossierTab enrichment={company.enrichment} closenessScore={company.closenessScore ?? null} enrichmentUpdatedAt={company.enrichmentUpdatedAt ?? null} emptyText="No dossier yet." />}
          <CompanyMetadataTab companyId={company.id} attributes={attributes} />
        </Fold>
        <Fold title="Changes" count={0}>
          <div className={c.scroll}><AuditLogEntries entries={auditEntries} /></div>
          {appEvents.length > 0 && <div className={s.section}><h3 className={s.h3}>From other apps</h3>{appEvents.map((e) => <div key={e.id} className={s.kv}><span>{e.eventType}, {e.agent?.name ?? e.sourceApp}</span><span>{formatDateTime(e.createdAt)}</span></div>)}</div>}
          <p className={s.last}>Added on {formatDate(company.createdAt)}</p>
        </Fold>
      </div>

      {log && <LogInteractionModal open onClose={() => { setLog(null); router.refresh(); }} companyId={company.id} personId={log === "company" ? null : log.personId} companyName={company.name} personName={log === "company" ? undefined : nameOf(log)} />}
      <SendEmailModal open={mailing} onClose={() => { setMailing(false); router.refresh(); }} companyId={company.id} personId={first?.personId} defaultTo={email ?? undefined} contextLabel={company.name} />
      <AddContactModal open={adding} onClose={() => { setAdding(false); router.refresh(); }} companyId={company.id} />
      {leaving && <LeaveCompanyModal open personName={nameOf(leaving)} companyName={company.name} onClose={() => setLeaving(null)}
        onConfirm={(at) => { const x = leaving; setLeaving(null); run(() => personLeftCompany(x.id, company.id, x.personId, at), () => router.refresh()); }} />}
    </div>
    </Sheet>
    </>
  );
}
