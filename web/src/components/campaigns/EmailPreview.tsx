import Link from "next/link";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import f from "@/components/frame/form.module.css";
import { fieldLabel, type Part } from "@/lib/campaigns/email-preview";
import { assetStateLabel } from "@/lib/campaigns/labels";
import type { QuickView, StepEmail } from "@/lib/campaigns/preview";
import { Missing } from "./Missing";
import s from "./quick-view.module.css";

/** Rendered text with each unresolved field as a visible marker (text only: React escapes every value). */
function PartsText({ parts }: { parts: readonly Part[] }) {
  return <>{parts.map((p, i) => ("t" in p ? <span key={i}>{p.t}</span> : <mark key={i} className={s.marker} aria-label={`empty field: ${fieldLabel(p.missing)}`}>{`{{${p.missing}}}`}</mark>))}</>;
}

/** One email of the sequence as this member would get it, with every gap named. */
export function EmailPreview({ e, sender, editHref }: { e: StepEmail; sender: QuickView["sender"]; editHref: string }) {
  if (!e.rendered) {
    return (
      <div className={s.mail}>
        <p className={f.hint}>Step {e.position}: no email content for this member. Nothing is attached to the step (or to the member&apos;s segment).</p>
        <Link href={editHref} className={f.link}>Attach content to the steps</Link>
      </div>
    );
  }
  const r = e.rendered;
  const approved = e.status === "live";
  return (
    <div className={s.mail}>
      <Facts>
        <Fact label="Status">
          <span className={s.state} data-s={e.status ?? undefined}>
            {e.status ? assetStateLabel(e.status) : "-"}{e.version ? `, v${e.version}` : ""}
            {e.approvedBy.length ? `, approved by: ${e.approvedBy.join(", ")}` : approved ? "" : ", not approved by anyone yet"}
            {e.via === "variant" ? " (segment variant)" : ""}
          </span>
        </Fact>
        <Fact label="From">{sender.from ?? <Missing>not set (Settings, Integrations, Resend)</Missing>}</Fact>
        <Fact label="Reply to">{sender.replyTo ?? <Missing>not given</Missing>}</Fact>
        <Fact label="Subject"><span className={f.strong}><PartsText parts={r.subject} /></span></Fact>
      </Facts>
      {!approved && <p className={s.warn}>Proposal: until it is live, no draft is made from this email and it is not sent.</p>}
      <pre className={s.letter}><PartsText parts={r.body} />{sender.footer ? `\n\n${sender.footer}` : ""}</pre>
      {!sender.footer && <p className={s.warn}>No unsubscribe footer set: sending is refused.</p>}
      {r.missing.length > 0 && <p className={s.warn}>Empty fields ({r.missing.length}): {r.missing.map(fieldLabel).join(", ")}. No draft is made from such an email.</p>}
      {r.suffix.length > 0 && <p className={s.warn}>A suffix is stuck to a field ({r.suffix.map(fieldLabel).join(", ")}): rewrite the template without suffixes on fields.</p>}
      {r.notes.map((n) => <p key={n} className={f.hint}>{n}</p>)}
    </div>
  );
}
