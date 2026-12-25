"use client";

import { useState } from "react";
import { getDueTouches, markDraftSentManually, type DueTouch } from "@/app/actions/outreach-campaigns";
import { en } from "@/lib/en";
import { canMarkSent } from "@/lib/outreach/campaign";
import type { DraftStatus } from "@/lib/outreach/drafts";
import k from "@/components/astryx/page.module.css";
import s from "./outreach.module.css";

type Sender = { id: number; name: string };

/**
 * "Mark as sent" — shared between the due-today list and the queue rows.
 * `disabledReason` (§6b): the draft's step template is not live, so the
 * server would refuse the send anyway — disable here and say why, instead of
 * letting the human hit the server's refusal.
 */
export function MarkSentControl({
  draftId, onSent, disabledReason,
}: { draftId: number; onSent: () => void; disabledReason?: string | null }) {
  const [open, setOpen] = useState(false);
  const [threadId, setThreadId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) {
    return (
      <div className={s.stackXs}>
        <button
          onClick={() => setOpen(true)}
          disabled={!!disabledReason}
          title={disabledReason ? en(disabledReason) : undefined}
          className={k.btn}
        >
          Mark as sent
        </button>
        {disabledReason && <span className={k.muted} style={{ color: "var(--ui-warning-text)" }}>{en(disabledReason)}</span>}
      </div>
    );
  }

  async function submit() {
    setPending(true);
    setError(null);
    const res = await markDraftSentManually({ draftId, externalThreadId: threadId.trim() || undefined });
    setPending(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    // The next touch's date shows on its own row ("Due") after the reload.
    setOpen(false);
    onSent();
  }

  return (
    <div className={s.stackXs}>
      <input
        className={s.field}
        value={threadId}
        onChange={(e) => setThreadId(e.target.value)}
        placeholder="Gmail thread id (optional)"
        disabled={pending}
      />
      <div className={s.btnRow}>
        <button
          onClick={submit}
          disabled={pending}
          className={`${k.btn} ${k.btnPrimary}`}
        >
          Record
        </button>
        <button
          onClick={() => setOpen(false)}
          disabled={pending}
          className={k.btn}
        >
          Cancel
        </button>
      </div>
      {error && <div className={k.muted} style={{ color: "var(--ui-danger-text)" }}>{error}</div>}
    </div>
  );
}

export default function DueToday({ touches: initialTouches, senders }: { touches: DueTouch[]; senders: Sender[] }) {
  const [touches, setTouches] = useState(initialTouches);
  const senderName = new Map(senders.map((s) => [s.id, s.name]));

  async function reload() {
    setTouches(await getDueTouches());
  }

  const groups = new Map<string, DueTouch[]>();
  for (const t of touches) {
    const key = t.senderUserId != null ? String(t.senderUserId) : "none";
    const list = groups.get(key);
    if (list) list.push(t);
    else groups.set(key, [t]);
  }

  return (
    <div className={k.card}>
      <h2 className={k.h2}>Due today</h2>
      {touches.length === 0 ? (
        <div className={k.muted}>No touches due today.</div>
      ) : (
        [...groups.entries()].map(([key, rows]) => (
          <div key={key} className={k.group}>
            <div className={k.groupHead}>
              <h3 className={k.groupTitle}>
                {key === "none" ? "Not selected" : senderName.get(Number(key)) ?? "Not selected"}
              </h3>
            </div>
            {rows.map((t) => {
              const overdue = new Date(t.dueAt) < new Date();
              return (
                <div key={t.draftId} className={k.row} data-u={overdue ? "overdue" : "today"}>
                  <span className={k.bar} />
                  <div className={k.cell}>
                    <span className={k.name}>
                      {t.companyName}
                      {t.personName && <span className={k.muted}> · {t.personName}</span>}
                    </span>
                    <span className={k.muted}>
                      Touch {t.step} · {t.subject}
                    </span>
                  </div>
                  <div className={k.cell}>
                    {overdue && <span className={`${k.strong} ${s.late}`}>Overdue</span>}
                    {!canMarkSent(t.status as DraftStatus) && <span className={k.muted}>Waiting for approval</span>}
                  </div>
                  <span className={`${k.muted} ${k.num}`}>
                    {new Date(t.dueAt).toLocaleString("en-GB", { timeZone: "Europe/Budapest", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <div className={k.cellEnd}>
                    {canMarkSent(t.status as DraftStatus) && (
                      <MarkSentControl draftId={t.draftId} onSent={reload} disabledReason={t.templateBlockedReason} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}
