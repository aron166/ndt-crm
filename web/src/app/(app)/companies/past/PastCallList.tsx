"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { logPastCall } from "@/app/actions/past-calls";
import { sendPastCall } from "@/lib/quick-call";
import { CallButton } from "../../leads/queue/CallButton";
import { useDeferredCall, DEFER_MS } from "../../leads/[id]/v2/useDeferredCall";
import s from "../../_today/today.module.css";
import { PAST_OUTCOMES, lastCallLabel, type PastOutcome, type PastRow } from "./past";
import { en } from "@/lib/en";
import { useBusy } from "@/lib/use-busy";

type Item = { row: PastRow; outcome: PastOutcome };

/**
 * Régi ügyfelek rows. Dialling opens the row's five result buttons, so they are waiting when the phone comes
 * back from the call. One tap logs it, with a few seconds to undo (the call log and the suppression list are
 * both add-only). "Van munka" goes straight to the new lead instead. All copy is PROPOSAL.
 */
export function PastCallList({ rows }: { rows: PastRow[] }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState<number | null>(null);
  const [done, setDone] = useState<Record<number, PastOutcome>>({});
  const [opening, startOpening] = useBusy();

  const undo = (id: number) => setDone((d) => Object.fromEntries(Object.entries(d).filter(([k]) => Number(k) !== id)));
  const fail = (id: number, error: string) => { undo(id); setOpen(id); toast({ body: error, type: "error", autoHideDuration: 10000 }); };
  // The tap that is sent later goes in a request that outlives the page; "Van munka" waits here for its lead.
  const save = ({ row, outcome }: Item) => (outcome === "work" ? logPastCall : sendPastCall)({ companyId: row.id, contactId: row.contactId, outcome })
    .catch(() => ({ error: `Could not save: ${row.name}. Try again.` }));

  const later = useDeferredCall<Item>((item) => {
    void save(item).then((r) => {
      if ("error" in r) { fail(item.row.id, r.error); return; }
      if (item.outcome === "do_not_call" && !r.suppressed) {
        toast({ body: `${item.row.name} is off the list. It was not added to the suppression list because there is no email address.`, autoHideDuration: 10000 });
      }
      if (r.keptLeadId != null) {
        toast({ body: `${item.row.name}: has a running order, so that lead stays open.`, autoHideDuration: 10000 });
      }
      router.refresh();
      undo(item.row.id); // the refreshed row carries the stored result
    });
  });

  function pick(row: PastRow, outcome: PastOutcome) {
    if (outcome === "work") {
      startOpening(async () => {
        const r = await save({ row, outcome });
        if ("error" in r) fail(row.id, r.error);
        else router.push(`/leads/${r.leadId}`);
      });
      return;
    }
    const key = `${row.id}:${outcome}`;
    if (!later.schedule(key, { row, outcome })) return;
    setDone((d) => ({ ...d, [row.id]: outcome }));
    setOpen(null);
    const dismiss = undoToast(toast, `${row.name}: ${label(outcome)}`, () => {
      if (later.cancel(key)) { undo(row.id); setOpen(row.id); } else toast({ body: "Already saved", autoHideDuration: 3000 });
    });
    later.bindDismiss(key, dismiss);
  }

  return (
    <ul className={s.list}>
      {rows.map((r) => (
        <li key={r.id} className={`${s.row} ${s.compact}`}>
          <Link href={`/companies/${r.id}`} className={s.body}>
            <span className={s.name}>{r.name}</span>
            <span className={s.muted}>{[r.city, r.contact ?? "no contact"].filter(Boolean).join(" · ")}</span>
            <span className={s.due}>
              <strong>{r.invoices} {r.invoices === 1 ? "invoice" : "invoices"}</strong>
              {r.lastYear && <span>last invoice: {r.lastYear}</span>}
              {done[r.id]
                ? <strong>now: {label(done[r.id])}</strong>
                : r.lastCall && <strong>{day(r.lastCall.at)}: {lastCallLabel(r.lastCall.outcome)}</strong>}
            </span>
          </Link>
          <div className={s.call}>
            <CallButton id={r.id} name={r.name} phone={r.phone} primary={false} href={`/companies/${r.id}`} onDial={() => setOpen(r.id)} />
            <span className={s.number}>{r.phone ?? "No phone number"}</span>
            {r.phone && !done[r.id] && open !== r.id && (
              <button type="button" className={s.resultToggle} onClick={() => setOpen(r.id)} aria-label={`Call outcome: ${r.name}`}>Outcome</button>
            )}
          </div>
          {open === r.id && (
            <div className={s.results} role="group" aria-label={`Call outcome: ${r.name}`}>
              {PAST_OUTCOMES.map((o) => (
                <button key={o.key} type="button" disabled={opening} onClick={() => pick(r, o.key)}
                  className={`${s.result} ${o.key === "work" ? s.resultMain : ""}`}>{en(o.label)}</button>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Closes itself on undo; returns the same close for the commit. */
function undoToast(toast: ReturnType<typeof useToast>, body: string, onUndo: () => void): () => void {
  const dismiss = toast({
    body, autoHideDuration: DEFER_MS,
    endContent: <Button variant="ghost" size="sm" label="Undo" onClick={() => { onUndo(); dismiss(); }} />,
  });
  return dismiss;
}

const label = (k: PastOutcome) => en(PAST_OUTCOMES.find((o) => o.key === k)!.label).toLowerCase();
const day = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Europe/Budapest", month: "long", day: "numeric" });
