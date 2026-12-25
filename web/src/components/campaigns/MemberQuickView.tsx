"use client";
// Prospect quick view: a side sheet over the member list or the Call mode card. Read only (the
// action writes nothing). Built on the native modal <dialog>: focus moves in, Esc closes, the page
// behind is inert, focus returns to the row. One primary action: open the company.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import k from "@/components/astryx/page.module.css";
import { en } from "@/lib/en";
import s from "@/app/(app)/campaigns/campaigns.module.css";
import { memberQuickViewAction } from "@/app/actions/campaign-hub";
import { assetStateLabel, CHANNEL_LABEL, memberStateLabel } from "@/lib/campaigns/labels";
import type { QuickView, StepEmail } from "@/lib/campaigns/preview";
import { fieldLabel, type Part } from "@/lib/campaigns/email-preview";
import type { StepChannel } from "@/lib/campaigns/rules";

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", year: "numeric" }) : null);
const Missing = ({ children }: { children: React.ReactNode }) => <span className={s.missing}>{children}</span>;

/** Rendered text with each unresolved field as a visible marker (text only: React escapes every value). */
export function PartsText({ parts }: { parts: readonly Part[] }) {
  return <>{parts.map((p, i) => ("t" in p ? <span key={i}>{p.t}</span> : <mark key={i} className={s.marker} aria-label={`empty field: ${fieldLabel(p.missing)}`}>{`{{${p.missing}}}`}</mark>))}</>;
}

export function EmailPreview({ e, sender, editHref }: { e: StepEmail; sender: QuickView["sender"]; editHref: string }) {
  if (!e.rendered) {
    return (
      <div className={s.mail}>
        <p className={k.muted} style={{ margin: 0 }}>Step {e.position}: no email content for this member. Nothing is attached to the step (or to the member&apos;s segment).</p>
        <Link href={editHref} className={k.link}>Attach content to the steps</Link>
      </div>
    );
  }
  const r = e.rendered;
  const approved = e.status === "live";
  return (
    <div className={s.mail}>
      <div className={s.mailMeta}>
        <span>Status</span>
        <span className={s.state} data-s={e.status ?? undefined}>
          {e.status ? assetStateLabel(e.status) : "-"}{e.version ? `, v${e.version}` : ""}
          {e.approvedBy.length ? `, approved by: ${e.approvedBy.join(", ")}` : approved ? "" : ", not approved by anyone yet"}
          {e.via === "variant" ? " (segment variant)" : ""}
        </span>
        <span>From</span><span>{sender.from ?? <Missing>not set (Settings, Integrations, Resend)</Missing>}</span>
        <span>Reply to</span><span>{sender.replyTo ?? <Missing>not given</Missing>}</span>
        <span>Subject</span><span className={k.strong}><PartsText parts={r.subject} /></span>
      </div>
      {!approved && <p className={s.flag}>Proposal: until it is live, no draft is made from this email and it is not sent.</p>}
      <pre className={s.mailBody}><PartsText parts={r.body} />{sender.footer ? `\n\n${sender.footer}` : ""}</pre>
      {!sender.footer && <p className={s.flag}>No unsubscribe footer set: sending is refused.</p>}
      {r.missing.length > 0 && <p className={s.flag}>Empty fields ({r.missing.length}): {r.missing.map(fieldLabel).join(", ")}. No draft is made from such an email.</p>}
      {r.suffix.length > 0 && <p className={s.flag}>A suffix is stuck to a field ({r.suffix.map(fieldLabel).join(", ")}): rewrite the template without suffixes on fields.</p>}
      {r.notes.map((n) => <p key={n} className={k.muted} style={{ margin: 0 }}>{n}</p>)}
    </div>
  );
}

function Body({ v, slug }: { v: QuickView; slug: string }) {
  const m = v.member;
  const h = v.history;
  const cl = h.controlLabor;
  const origin = v.contact.origin;
  const hasHistory = h.leads.length || h.deals.length || h.campaigns.length || h.events.length || h.interactions || cl.accountType || cl.customerValue || cl.frequency || cl.methods.length;
  return (
    <>
      <section className={s.sheetSec} aria-labelledby="qv-why">
        <h3 id="qv-why">Why on the list</h3>
        <div>{m.why ?? <Missing>No reason recorded for this member.</Missing>}</div>
        <div className={k.muted}>Source: {m.source ?? "not recorded (the load did not store it)"}{m.importBatch ? `, load: ${m.importBatch}` : ""}</div>
      </section>
      <section className={s.sheetSec} aria-labelledby="qv-contact">
        <h3 id="qv-contact">Contact</h3>
        {v.contact.name ? <div className={k.strong}>{v.contact.name}{v.contact.role ? `, ${v.contact.role}` : ""}</div> : <Missing>No named contact.</Missing>}
        <div>
          {v.contact.email
            ? <>{v.contact.email} <span className={k.muted}>({v.contact.kind === "role" ? "shared address" : "personal address"})</span></>
            : <Missing>No email address.</Missing>}
        </div>
        <div>{v.contact.phone ?? <Missing>No phone number.</Missing>}</div>
        <div className={k.muted}>
          Found: {origin?.kind === "page" ? <>by the list builder on this page: <span className={s.code}>{origin.value}</span></>
            : origin?.kind === "load" ? `from the load file (${origin.value ?? "?"}); the page it was found on is not recorded`
            : origin?.kind === "crm" ? "already in the CRM (existing contact)"
            : "not recorded"}
        </div>
      </section>
      <section className={s.sheetSec} aria-labelledby="qv-state">
        <h3 id="qv-state">Status in the campaign</h3>
        <div>{memberStateLabel(m.state)}, step {m.stepPosition} of {m.stepCount}{m.stepChannel ? ` (${CHANNEL_LABEL[m.stepChannel as StepChannel] ?? m.stepChannel})` : ""}</div>
        <div className={k.muted}>Attempts: {m.attempts}{m.lastOutcome ? `, last: ${m.lastOutcome}` : ""}{m.lastTouchedAt ? `, ${day(m.lastTouchedAt)}` : ""}</div>
      </section>
      <section className={s.sheetSec} aria-labelledby="qv-history">
        <h3 id="qv-history">History with us</h3>
        {!hasHistory && <Missing>No history in the CRM: no lead, job, earlier campaign or Control Labor data.</Missing>}
        {h.leads.map((l) => <div key={l.id}><Link href={`/leads/${l.id}`} className={k.link}>Lead #{l.id}</Link> <span className={k.muted}>{en(l.status) ?? ""} {l.outcome}{l.at ? `, ${day(l.at)}` : ""}</span></div>)}
        {h.deals.map((d) => <div key={d.id}>Job: {d.title} <span className={k.muted}>{en(d.stage) ?? ""}</span></div>)}
        {h.campaigns.map((c) => <div key={c.slug}><Link href={`/campaigns/${c.slug}`} className={k.link}>{c.name}</Link> <span className={k.muted}>{memberStateLabel(c.state)}</span></div>)}
        {h.events.length > 0 && <div className={k.muted}>Touches here: {h.events.map((e) => `step ${e.step} ${e.outcome} (${day(e.at)})`).join("; ")}</div>}
        {h.interactions > 0 && <div className={k.muted}>Interactions logged: {h.interactions}{h.lastInteraction ? `, last ${day(h.lastInteraction)}` : ""}</div>}
        {(cl.accountType || cl.customerValue || cl.frequency || cl.methods.length > 0) && (
          <div className={k.muted}>Control Labor: {[cl.accountType, cl.customerValue ? `${cl.customerValue.toLocaleString("en-GB")} Ft turnover` : null, cl.frequency, cl.methods.length ? cl.methods.join("/") : null].filter(Boolean).join(", ")}</div>
        )}
      </section>
      <section className={s.sheetSec} aria-labelledby="qv-mail">
        <h3 id="qv-mail">The email as they would get it</h3>
        {v.emails.length === 0 && <Missing>The campaign has no email step.</Missing>}
        {v.emails.map((e) => <EmailPreview key={e.position} e={e} sender={v.sender} editHref={`/campaigns/${slug}?tab=overview`} />)}
      </section>
    </>
  );
}

export function MemberQuickView({ slug, memberId, onClose }: { slug: string; memberId: number | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Keyed by member id: a result for another row is never shown, and no state is reset inside the effect.
  const [res, setRes] = useState<{ id: number; view?: QuickView; error?: string } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (memberId == null) {
      if (!d.open) return;
      if (typeof d.close === "function") d.close();
      else d.removeAttribute("open");
      return;
    }
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    let live = true;
    memberQuickViewAction(slug, memberId)
      .then((r) => { if (live) setRes("error" in r ? { id: memberId, error: r.error } : { id: memberId, view: r.view }); })
      .catch(() => { if (live) setRes({ id: memberId, error: "Network error, try again" }); });
    return () => { live = false; };
  }, [slug, memberId]);

  const mine = res && res.id === memberId ? res : null;
  const view = mine?.view ?? null;
  const error = mine?.error ?? null;
  const v = view;
  const sub = v ? [v.member.segmentLabel ? `${v.member.segment}: ${en(v.member.segmentLabel)}` : "segment unknown", v.member.lane, v.member.city, v.member.tier ? `tier ${v.member.tier}` : null].filter(Boolean).join(" · ") : "";
  return (
    <dialog ref={ref} className={s.sheet} aria-labelledby="qv-title" aria-describedby={v ? "qv-sub" : undefined} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}>
      {/* Fills the sheet, so only a click on the backdrop has the dialog itself as its target (Vanda PR 195, note 7). */}
      <div className={s.sheetInner}>
      <div className={s.sheetHead}>
        <div>
          <h2 id="qv-title">{v ? v.company.name : "Member"}</h2>
          {v && <div id="qv-sub" className={k.muted}>{sub}</div>}
        </div>
        <button type="button" className={`${k.btn} ${k.btnIcon}`} onClick={() => ref.current?.close()} aria-label="Close">×</button>
      </div>
      <div className={s.sheetBody} aria-busy={!v && !error}>
        {error && <p className={s.err} role="alert">{error}</p>}
        {!v && !error && <p className={k.muted} role="status">Loading...</p>}
        {v && v.problems.length > 0 && (
          <ul className={s.flag} aria-label="What is missing" style={{ listStyle: "none" }}>
            {v.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {v && <Body v={v} slug={slug} />}
      </div>
      {v && (
        <div className={s.sheetFoot}>
          <Link href={`/companies/${v.company.id}`} className={`${k.btn} ${k.btnPrimary}`}>Open company</Link>
          {v.history.leadId && <Link href={`/leads/${v.history.leadId}`} className={k.btn}>Open lead</Link>}
        </div>
      )}
      </div>
    </dialog>
  );
}
