"use client";
// Load members: pick a prepared file (members wire rows or the launch-list builder's rows),
// dry run with counts, then apply by a logged-in admin or manager (service-enforced; an app key
// can only dry-run). A batch nobody has touched can be undone, after its own dry run.

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { Field } from "@/components/frame/Field";
import { Section } from "@/components/frame/Section";
import f from "@/components/frame/form.module.css";
import { uiBatchId } from "@/lib/campaigns/labels";
import { loadMembersAction, undoBatchAction } from "@/app/actions/campaign-hub";
import s from "../campaigns.module.css";
import { Said, type SaidMessage } from "../Said";

type Summary = {
  total: number; add: number; refresh: number; skip: number; newCompanies: number; newPersons: number;
  needsContact: number; needsEmail: number; skipped: Record<string, number>;
};

/** The five counts Áron asked for, from a dry-run summary. */
export function loadCounts(sm: Summary) {
  return [
    { k: "New", v: sm.add },
    { k: "Updated", v: sm.refresh },
    { k: "Skipped, has an open sale", v: sm.skipped.open_lead ?? 0 },
    { k: "Skipped, suppressed", v: sm.skipped.suppressed ?? 0 },
    { k: "Skipped, duplicate", v: (sm.skipped.duplicate_in_payload ?? 0) + (sm.skipped.already_member ?? 0) },
    { k: "Skipped, unknown ID", v: sm.skipped.unknown_company_id ?? 0 },
    { k: "No email (needs one)", v: sm.needsEmail },
    { k: "No contact details", v: sm.needsContact },
  ];
}

export interface BatchRow { batch: string; members: number; touched: number; createdAt: string | Date | null }

/** Above Next's 1 MB server-action body limit the action would fail; refuse it in the browser. */
const MAX_FILE_BYTES = 900_000;
const neverChanges = () => () => {};

export function MemberLoad({ slug, status, canOperate, closed, batches }: { slug: string; status: string; canOperate: boolean; closed: boolean; batches: BatchRow[] }) {
  const live = status === "running" || status === "paused";
  const router = useRouter();
  const [fileText, setFileText] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  // The generated id shows only in the browser: a random id in the server HTML would not match (hydration).
  const inBrowser = useSyncExternalStore(neverChanges, () => true, () => false);
  const [firstBatch] = useState(() => uiBatchId(new Date()));
  const [typedBatch, setBatch] = useState<string | null>(null);
  const batch = typedBatch ?? (inBrowser ? firstBatch : "");
  const [dry, setDry] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<SaidMessage>(null);
  const [undo, setUndo] = useState<{ batch: string; summary: { members: number; remove: number; keptTouched: number; softDeleteCompanies: number; softDeletePersons: number } } | null>(null);

  async function onFile(f: File | undefined) {
    setDry(null);
    setMsg(null);
    if (!f) return setFileText(null);
    if (f.size > MAX_FILE_BYTES) {
      setFileText(null);
      return setMsg({ ok: false, text: "The file is too large (about 900 KB at most); split it into several loads" });
    }
    setFileName(f.name);
    setFileText(await f.text());
  }

  async function run(dryRun: boolean) {
    if (!fileText) return;
    setBusy(true);
    setMsg(null);
    let r: Awaited<ReturnType<typeof loadMembersAction>>;
    try {
      r = await loadMembersAction(slug, { fileText, batch, dryRun });
    } catch {
      return setMsg({ ok: false, text: "Network error, try again" });
    } finally {
      setBusy(false);
    }
    if ("error" in r) return setMsg({ ok: false, text: r.error });
    if (dryRun) return setDry(r.summary as Summary);
    setMsg({ ok: true, text: `Loaded: ${r.added} new, ${r.summary.refresh} updated (${batch}).${live ? " The campaign is a draft again." : ""}` });
    setDry(null);
    setFileText(null);
    setFileName("");
    setBatch(uiBatchId(new Date()));
    router.refresh();
  }

  async function startUndo(b: string, dryRun: boolean) {
    setBusy(true);
    setMsg(null);
    let r: Awaited<ReturnType<typeof undoBatchAction>>;
    try {
      r = await undoBatchAction(slug, b, dryRun);
    } catch {
      return setMsg({ ok: false, text: "Network error, try again" });
    } finally {
      setBusy(false);
    }
    if ("error" in r) return setMsg({ ok: false, text: r.error ?? "Error" });
    if (dryRun) return setUndo({ batch: b, summary: r.summary });
    setUndo(null);
    setMsg({ ok: true, text: `Undone: ${r.summary.remove} members (${b}).` });
    router.refresh();
  }

  return (
    <Section title="Load members">
      <div className={f.form}>
        {closed ? <p className={f.hint}>Members cannot be added to a closed campaign.</p> : (
          <>
            <div className={f.grid}>
              <Field label="File" hint="JSON from the list builder"><input type="file" accept=".json,application/json" onChange={(e) => onFile(e.target.files?.[0])} /></Field>
              <Field label="Load ID"><input className="input-ds" value={batch} onChange={(e) => { setBatch(e.target.value); setDry(null); }} pattern="[A-Za-z0-9_-]{1,64}" maxLength={64} /></Field>
            </div>
            <div className={f.actions}>
              <button type="button" className={dry ? "btn" : "btn primary"} disabled={!fileText || !batch || busy} onClick={() => run(true)}>Dry run</button>
              {dry && <button type="button" className="btn primary" disabled={busy || !canOperate || dry.add + dry.refresh === 0} onClick={() => run(false)}>Load ({dry.add + dry.refresh})</button>}
              <span className={f.muted}>{fileName || "A dry run writes nothing."}</span>
            </div>
            {dry && !canOperate && <p className={f.hint}>Loading needs the admin or manager role.</p>}
            {dry && live && <p className={s.warn}>The campaign is running: after a load it goes back to draft, and the daily list is empty until Áron approves again.</p>}
            {dry && <div role="group" aria-label="Dry run result" className={s.dry}><Facts>{loadCounts(dry).map((c) => <Fact key={c.k} label={c.k}>{c.v}</Fact>)}</Facts></div>}
          </>
        )}
        <Said msg={msg} />
      </div>
      {batches.length > 0 && (
        <ul className={f.lines} aria-label="Loads">
          {batches.map((b) => (
            <li key={b.batch} className={f.line}>
              <span>{b.batch} <span className={f.muted}>{b.members} {b.members === 1 ? "member" : "members"}{b.touched > 0 ? `, ${b.touched} already touched` : ""}</span></span>
              {b.touched === 0 && canOperate && <button type="button" className="btn-text" disabled={busy} onClick={() => startUndo(b.batch, true)}>Undo</button>}
            </li>
          ))}
        </ul>
      )}
      {undo && (
        <div className={f.form} role="group" aria-label="Confirm undo">
          <p className={f.text}>{undo.batch}: members removed {undo.summary.remove}. Archived, as this load created them: companies {undo.summary.softDeleteCompanies}, people {undo.summary.softDeletePersons}. Touched members kept: {undo.summary.keptTouched}.{live ? " The campaign goes back to draft." : ""}</p>
          <div className={f.actions}>
            <button type="button" className="btn primary" disabled={busy} onClick={() => startUndo(undo.batch, false)}>Confirm undo</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setUndo(null)}>Cancel</button>
          </div>
        </div>
      )}
    </Section>
  );
}
