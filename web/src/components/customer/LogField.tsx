"use client";

import { useRef } from "react";
import s from "./log-field.module.css";

/** On top of a history: write what happened, then say whether it was a call or a note. */
export function LogField({ value, onChange, onCall, onNote, pending }: {
  value: string;
  onChange: (v: string) => void;
  /** Opens the result of a call, with the words already written. Only shown on a phone: elsewhere the band has this button. */
  onCall?: () => void;
  onNote: () => void;
  pending: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  return (
    <div className={s.log}>
      <textarea ref={box} className={s.text} rows={1} aria-label="What happened?" placeholder="What happened?" value={value} onChange={(e) => onChange(e.target.value)} />
      <div className={s.buttons}>
        {onCall && <button type="button" className={`btn sm ${s.call}`} disabled={pending} onClick={onCall}>Log a call</button>}
        <button type="button" className="btn sm" disabled={pending} onClick={() => (value.trim() ? onNote() : box.current?.focus())}>Add a note</button>
      </div>
    </div>
  );
}
