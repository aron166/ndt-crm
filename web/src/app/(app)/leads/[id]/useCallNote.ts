"use client";

import { useCallback, useEffect, useState } from "react";

// The board and the drive list hand their note over in the same slot: { note, at }.
const MAX_AGE = 12 * 60 * 60_000;
const slot = (leadId: number) => `callNote:${leadId}`;

export function readCallNote(leadId: number): string {
  try {
    const v = JSON.parse(sessionStorage.getItem(slot(leadId)) ?? "null") as { note?: string; at?: number } | null;
    return v?.note && typeof v.at === "number" && Date.now() - v.at < MAX_AGE ? v.note : "";
  } catch { return ""; /* storage blocked or unreadable */ }
}

export function writeCallNote(leadId: number, note: string): void {
  try {
    if (note.trim()) sessionStorage.setItem(slot(leadId), JSON.stringify({ note, at: Date.now() }));
    else sessionStorage.removeItem(slot(leadId));
  } catch { /* storage blocked */ }
}

/**
 * The call note survives leaving the page: every keystroke is kept for this tab, and only a logged call removes it.
 * `logged(note)` keeps what was typed after that call was sent; without a note it clears everything.
 */
export function useCallNote(leadId: number) {
  const [note, setNote] = useState("");
  // After mount: the server has no storage, so the first render must be empty on both sides.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- one read of browser storage
  useEffect(() => { setNote(readCallNote(leadId)); }, [leadId]);

  const type = useCallback((v: string) => { setNote(v); writeCallNote(leadId, v); }, [leadId]);
  const logged = useCallback((sent?: string) => {
    const done = (cur: string) => sent === undefined || cur.trim() === sent.trim();
    // Storage first and on its own: the write may finish after this page was left.
    if (done(readCallNote(leadId))) writeCallNote(leadId, "");
    setNote((cur) => (done(cur) ? "" : cur));
  }, [leadId]);

  return { note, type, logged };
}
