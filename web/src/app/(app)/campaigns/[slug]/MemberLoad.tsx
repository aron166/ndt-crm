"use client";
// Load members: pick a prepared file (members wire rows or the launch-list builder's rows),
// dry run with counts, then apply by a logged-in admin or manager (service-enforced; an app key
// can only dry-run). A batch nobody has touched can be undone, after its own dry run.

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import k from "@/components/astryx/page.module.css";
import { uiBatchId } from "@/lib/campaigns/labels";
import { loadMembersAction, undoBatchAction } from "@/app/actions/campaign-hub";
import s from "../campaigns.module.css";

type Summary = {
  total: number; add: number; refresh: number; skip: number; newCompanies: number; newPersons: number;
  needsContact: number; needsEmail: number; skipped: Record<string, number>;
};

/** The five counts Áron asked for, from a dry-run summary. */
export function loadCounts(sm: Summary) {
  return [
    { k: "New members", v: sm.add },
    { k: "Updated (now has contact details)", v: sm.refresh },
    { k: "Already a lead (skipped)", v: sm.skipped.open_lead ?? 0 },
    { k: "Suppressed (skipped)", v: sm.skipped.suppressed ?? 0 },
    { k: "Duplicate (skipped)", v: (sm.skipped.duplicate_in_payload ?? 0) + (sm.skipped.already_member ?? 0) },
    { k: "Unknown CRM ID (skipped)", v: sm.skipped.unknown_company_id ?? 0 },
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
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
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
    <section className={k.section} aria-label="Load members">
      <h2 className={k.groupTitle}>Load members</h2>
      {closed ? <p className={k.muted}>Members cannot be added to a closed campaign.</p> : (
        <>
          <p className={k.muted}>A prepared file (JSON: list builder rows or member rows). Dry run first: nothing is written. An admin or manager can load.</p>
          <div className={k.filters}>
            <label className={s.field}>
              <span>File</span>
              <input type="file" accept=".json,application/json" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            <label className={s.field}>
              <span>Load ID</span>
              <input className={s.input} value={batch} onChange={(e) => { setBatch(e.target.value); setDry(null); }} pattern="[A-Za-z0-9_-]{1,64}" maxLength={64} />
            </label>
          </div>
          {fileName && <p className={k.muted}>{fileName}</p>}
          <div className={k.actions}>
            <button type="button" className={`${k.btn} ${dry ? "" : k.btnPrimary}`} disabled={!fileText || !batch || busy} onClick={() => run(true)}>Dry run</button>
            {dry && (
              <button type="button" className={`${k.btn} ${k.btnPrimary}`} disabled={busy || !canOperate || dry.add + dry.refresh === 0} onClick={() => run(false)}>
                Load ({dry.add + dry.refresh})
              </button>
            )}
          </div>
          {dry && !canOperate && <p className={k.muted}>Loading needs the admin or manager role.</p>}
          {dry && live && <p className={k.muted}>The campaign is running: after a load it goes back to draft, and the daily list is empty until Áron approves again.</p>}
          {dry && (
            <div className={s.counts} aria-label="Dry run result">
              {loadCounts(dry).map((c) => (
                <div key={c.k} className={k.stat}><span className={k.statK}>{c.k}</span><span className={k.statV}>{c.v}</span></div>
              ))}
            </div>
          )}
        </>
      )}
      {msg && <p className={msg.ok ? s.ok : s.err} role="status">{msg.text}</p>}

      {batches.length > 0 && (
        <div className={k.tableWrap}>
          <table className={k.table}>
            <thead><tr><th>Load</th><th>Members</th><th>Touched</th><th /></tr></thead>
            <tbody>
              {batches.map((b) => (
                <tr key={b.batch}>
                  <td className={s.code}>{b.batch}</td>
                  <td className={k.num}>{b.members}</td>
                  <td className={k.num}>{b.touched}</td>
                  <td>
                    {b.touched === 0 && canOperate
                      ? <button type="button" className={k.btn} disabled={busy} onClick={() => startUndo(b.batch, true)}>Undo</button>
                      : <span className={k.muted}>{b.touched > 0 ? "already touched" : ""}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {undo && (
        <div className={s.confirm} role="group" aria-label="Confirm undo">
          <p>{undo.batch}: members removed {undo.summary.remove}. Archived, as this load created them: companies {undo.summary.softDeleteCompanies}, people {undo.summary.softDeletePersons}. Touched members kept: {undo.summary.keptTouched}.{live ? " The campaign goes back to draft." : ""}</p>
          <div className={k.actions}>
            <button type="button" className={k.btn} disabled={busy} onClick={() => startUndo(undo.batch, false)}>Confirm undo</button>
            <button type="button" className={k.btn} disabled={busy} onClick={() => setUndo(null)}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
