"use client";

import { useCallback, useEffect, useState } from "react";
import { readCallNote, writeCallNote } from "@/lib/leads/call-note";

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
