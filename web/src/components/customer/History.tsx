"use client";

import { useState } from "react";
import Link from "next/link";
import { en } from "@/lib/en";
import { interactionDirectionLabel, interactionOutcomeLabel, interactionTypeLabel } from "@/lib/interactions";
import { callOutcomeLabel } from "@/lib/leads/outcomes";
import { formatDateTime, fullName } from "@/lib/utils";
import s from "@/app/(app)/leads/[id]/v2/lead2.module.css";

export interface HistoryItem {
  id: number; type: string | null; direction: string | null; notes: string | null; outcome: string | null; occurredAt: string | Date;
  person?: { id: number; firstName: string | null; lastName: string | null } | null;
}
const SHOWN = 8;

/** Every call, mail and meeting with this customer, the newest first. */
export function History({ items }: { items: HistoryItem[] }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <p className={s.muted}>Nothing yet. A call or a mail you log shows up here.</p>;
  return (
    <>
      <ul className={s.papers}>
        {(all ? items : items.slice(0, SHOWN)).map((r) => (
          <li key={r.id} className={s.paper}>
            <span className={s.paperMain}>
              <strong>{[interactionTypeLabel(r.type), r.direction && interactionDirectionLabel(r.direction)].filter(Boolean).join(", ")}</strong>
              {r.notes && <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{en(r.notes)}</span>}
              {r.outcome && <span>{en(interactionOutcomeLabel(callOutcomeLabel(r.outcome)))}</span>}
              <span className={s.last}>{formatDateTime(r.occurredAt)}{r.person && <>{" · "}<Link href={`/persons/${r.person.id}`}>{fullName(r.person.firstName, r.person.lastName)}</Link></>}</span>
            </span>
          </li>
        ))}
      </ul>
      {!all && items.length > SHOWN && <button type="button" className={`${s.linkBtn} ${s.more}`} onClick={() => setAll(true)}>Earlier ({items.length - SHOWN})</button>}
    </>
  );
}
