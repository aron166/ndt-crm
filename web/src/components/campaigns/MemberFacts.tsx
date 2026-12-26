import Link from "next/link";
import f from "@/components/frame/form.module.css";
import { CHANNEL_LABEL, memberStateLabel } from "@/lib/campaigns/labels";
import type { QuickView } from "@/lib/campaigns/preview";
import type { StepChannel } from "@/lib/campaigns/rules";
import { en } from "@/lib/en";
import { DEFAULT_LEAD_STATUSES, leadStatusLabel } from "@/lib/leads/statuses";
import { EmailPreview } from "./EmailPreview";
import { Missing } from "./Missing";
import s from "./quick-view.module.css";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" }) : null);

/** What we know of one member: why, whom to reach, where it stands, what happened, and the emails. */
export function MemberFacts({ v, slug }: { v: QuickView; slug: string }) {
  const m = v.member;
  const h = v.history;
  const cl = h.controlLabor;
  const origin = v.contact.origin;
  const hasHistory = h.leads.length || h.deals.length || h.campaigns.length || h.events.length || h.interactions || cl.accountType || cl.customerValue || cl.frequency || cl.methods.length;
  return (
    <>
      <section className={s.sec} aria-labelledby="qv-why">
        <h3 id="qv-why">Why on the list</h3>
        <div>{m.why ?? <Missing>No reason recorded for this member.</Missing>}</div>
        <div className={f.muted}>Source: {m.source ?? "not recorded (the load did not store it)"}{m.importBatch ? `, load: ${m.importBatch}` : ""}</div>
      </section>
      <section className={s.sec} aria-labelledby="qv-contact">
        <h3 id="qv-contact">Contact</h3>
        {v.contact.name ? <div className={f.strong}>{v.contact.name}{v.contact.role ? `, ${v.contact.role}` : ""}</div> : <Missing>No named contact.</Missing>}
        <div>
          {v.contact.email
            ? <>{v.contact.email} <span className={f.muted}>({v.contact.kind === "role" ? "shared address" : "personal address"})</span></>
            : <Missing>No email address.</Missing>}
        </div>
        <div>{v.contact.phone ?? <Missing>No phone number.</Missing>}</div>
        <div className={f.muted}>
          Found: {origin?.kind === "page" ? <>by the list builder on this page: <span className={s.code}>{origin.value}</span></>
            : origin?.kind === "load" ? `from the load file (${origin.value ?? "?"}); the page it was found on is not recorded`
            : origin?.kind === "crm" ? "already in the CRM (existing contact)"
            : "not recorded"}
        </div>
      </section>
      <section className={s.sec} aria-labelledby="qv-state">
        <h3 id="qv-state">Status in the campaign</h3>
        <div>{memberStateLabel(m.state)}, step {m.stepPosition} of {m.stepCount}{m.stepChannel ? ` (${CHANNEL_LABEL[m.stepChannel as StepChannel] ?? m.stepChannel})` : ""}</div>
        <div className={f.muted}>Attempts: {m.attempts}{m.lastOutcome ? `, last: ${m.lastOutcome}` : ""}{m.lastTouchedAt ? `, ${day(m.lastTouchedAt)}` : ""}</div>
      </section>
      <section className={s.sec} aria-labelledby="qv-history">
        <h3 id="qv-history">History with us</h3>
        {!hasHistory && <Missing>No history in the CRM: no sale, job, earlier campaign or Control Labor data.</Missing>}
        {h.leads.map((l) => <div key={l.id}><Link href={`/leads/${l.id}`} className={f.link}>Sale {l.id}</Link> <span className={f.muted}>{[en(leadStatusLabel(l.status, DEFAULT_LEAD_STATUSES)), l.outcome !== "open" && l.outcome !== l.status && l.outcome, l.at && day(l.at)].filter(Boolean).join(", ")}</span></div>)}
        {h.deals.map((d) => <div key={d.id}>Job: {d.title} <span className={f.muted}>{en(d.stage) ?? ""}</span></div>)}
        {h.campaigns.map((c) => <div key={c.slug}><Link href={`/campaigns/${c.slug}`} className={f.link}>{c.name}</Link> <span className={f.muted}>{memberStateLabel(c.state)}</span></div>)}
        {h.events.length > 0 && <div className={f.muted}>Touches here: {h.events.map((e) => `step ${e.step} ${e.outcome} (${day(e.at)})`).join("; ")}</div>}
        {h.interactions > 0 && <div className={f.muted}>Interactions logged: {h.interactions}{h.lastInteraction ? `, last ${day(h.lastInteraction)}` : ""}</div>}
        {(cl.accountType || cl.customerValue || cl.frequency || cl.methods.length > 0) && (
          <div className={f.muted}>Control Labor: {[cl.accountType, cl.customerValue ? `${cl.customerValue.toLocaleString("en-GB")} Ft turnover` : null, cl.frequency, cl.methods.length ? cl.methods.join("/") : null].filter(Boolean).join(", ")}</div>
        )}
      </section>
      <section className={s.sec} aria-labelledby="qv-mail">
        <h3 id="qv-mail">The email as they would get it</h3>
        {v.emails.length === 0 && <Missing>The campaign has no email step.</Missing>}
        {v.emails.map((e) => <EmailPreview key={e.position} e={e} sender={v.sender} editHref={`/campaigns/${slug}?tab=overview`} />)}
      </section>
    </>
  );
}
