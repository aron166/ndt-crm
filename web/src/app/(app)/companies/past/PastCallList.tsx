"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { useToast } from "@astryxdesign/core/Toast";
import { logPastCall } from "@/app/actions/past-calls";
import { sendPastCall } from "@/lib/quick-call";
import { useDeferredCall, DEFER_MS } from "../../leads/[id]/v2/useDeferredCall";
import { PAST_OUTCOMES, lastCallLabel, type PastOutcome, type PastRow } from "./past";
import { CallIcon } from "@/components/CallIcon";
import { Table, type Col } from "@/components/frame/Table";
import { en } from "@/lib/en";
import { shortDate } from "@/lib/short-date";
import { useBusy } from "@/lib/use-busy";
import s from "./past.module.css";

type Item = { row: PastRow; outcome: PastOutcome };

/**
 * The call list of past customers, a row each. Dialling opens the row's five result buttons, so they are waiting when the phone comes
 * back from the call. One tap logs it, with a few seconds to undo (the call log and the suppression list are
 * both add-only). "Van munka" goes straight to the new lead instead.
 */
export function PastCallList({ rows, now, empty }: { rows: PastRow[]; now: Date; empty: ReactNode }) {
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
        toast({ body: `${item.row.name}: has a running job, so that stays open.`, autoHideDuration: 10000 });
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

  const lastCall = (r: PastRow) => (done[r.id] ? `${label(done[r.id])}, now` : r.lastCall ? `${lastCallLabel(r.lastCall.outcome)}, ${shortDate(r.lastCall.at, now)}` : null);
  const ask = (r: PastRow) => setOpen(open === r.id ? null : r.id);
  const town = rows.some((r) => r.city);
  const cols: Col<PastRow>[] = [
    ...(town ? [{ key: "town", label: "Town", width: 148, drop: 2 as const, cell: (r: PastRow) => r.city }] : []),
    { key: "invoices", label: "Invoices", width: 148, drop: 3, cell: (r) => <>{r.invoices}{r.lastYear && <span className={s.quiet}>{r.invoices === 1 ? " in " : ", last in "}{r.lastYear}</span>}</> },
    ...(rows.some((r) => r.bought != null) ? [{ key: "bought", label: "Bought, net Ft", width: 132, num: true, drop: 2 as const, cell: (r: PastRow) => r.bought != null && Math.round(r.bought).toLocaleString("en-GB") }] : []),
    { key: "call", label: "Last call", width: 200, cell: (r) => lastCall(r) },
    { key: "phone", label: "Phone", width: 156, cell: (r) => (r.phone ? <span className={s.number}>{r.phone}</span> : <span className={s.quiet}>no number</span>) },
    { key: "do", label: "Call and its outcome", width: 156, bare: true, phone: "act", cell: (r) => r.phone && (
      <span className={s.do}>
        {!done[r.id] && <button type="button" className={`btn sm ghost ${s.outcome}`} aria-expanded={open === r.id} aria-label={`Call outcome: ${r.name}`} onClick={() => ask(r)}><ClipboardCheck aria-hidden /><span>Outcome</span></button>}
        <CallIcon phone={r.phone} name={r.name} behind={() => setOpen(r.id)} />
      </span>
    ) },
  ];

  return (
    <Table
      label="Past customers" empty={empty} nameLabel="Company" rows={rows} cols={cols} rowKey={(r) => r.id} name={(r) => r.name} about={(r) => r.contact ?? "no contact"} href={(r) => `/companies/${r.id}`}
      phone={(r) => lastCall(r) ?? [r.contact, `${r.invoices} ${r.invoices === 1 ? "invoice" : "invoices"}${r.lastYear ? `, ${r.lastYear}` : ""}`].filter(Boolean).join(", ")}
      under={(r) => open === r.id && (
        <div className={s.results} role="group" aria-label={`Call outcome: ${r.name}`}>
          {PAST_OUTCOMES.map((o) => <button key={o.key} type="button" disabled={opening} onClick={() => pick(r, o.key)} className={o.key === "work" ? "btn sm primary" : "btn sm"}>{en(o.label)}</button>)}
        </div>
      )}
    />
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
