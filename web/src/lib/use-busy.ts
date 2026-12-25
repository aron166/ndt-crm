"use client";

import { useCallback, useRef, useState } from "react";

/**
 * Busy while a save runs: `const [busy, run] = useBusy()`. The same shape as useTransition, for work that calls a server action.
 * Not useTransition itself: a save inside a transition is tied to the page refresh that follows it, and React then now and
 * then waits for ever: the button stays grey and the page shows the old data until a reload.
 */
export function useBusy(): [boolean, (work: () => void | Promise<void>) => void] {
  const [running, setRunning] = useState(0);
  const count = useRef(0);
  const run = useCallback((work: () => void | Promise<void>) => {
    setRunning(++count.current);
    // A failure the caller did not catch goes to the page's error screen, as it does in a transition.
    void (async () => work())().catch((e: unknown) => setRunning(() => { throw e; })).finally(() => setRunning(--count.current));
  }, []);
  return [running > 0, run];
}
