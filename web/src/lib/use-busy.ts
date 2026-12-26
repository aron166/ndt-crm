"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Failed = (error: unknown) => void;
/** What a form says when a save did not get through. */
export const NOT_SAVED = "Could not save. Try again.";

const listeners = new Set<Failed>();
/** Hears every failed save that its own form does not answer for (components/layout/SaveFailed.tsx says it). Returns the way to stop. */
export function onFailure(tell: Failed) {
  listeners.add(tell);
  return () => { listeners.delete(tell); };
}

/** A redirect or "not found" of a server action travels as an error too: that one is for the router. */
const forRouter = (e: unknown) => String((e as { digest?: unknown } | null)?.digest ?? "").startsWith("NEXT_");

/**
 * Busy while a save runs: `const [busy, run] = useBusy()`. The same shape as useTransition, for work that calls a server action.
 * Not useTransition itself: a save inside a transition is tied to the page refresh that follows it, and React then now and
 * then waits for ever: the button stays grey and the page shows the old data until a reload.
 * A save that breaks (no connection) never takes the page away, so what was typed stays: `onError` says it in the form, without it
 * the app shows one line.
 */
export function useBusy(onError?: Failed): [boolean, (work: () => void | Promise<void>) => void] {
  const [running, setRunning] = useState(0);
  const count = useRef(0), own = useRef(onError);
  useEffect(() => { own.current = onError; });
  const run = useCallback((work: () => void | Promise<void>) => {
    setRunning(++count.current);
    void (async () => work())().catch((e: unknown) => {
      if (forRouter(e)) return setRunning(() => { throw e; });
      console.error(e);
      if (own.current) own.current(e);
      else listeners.forEach((tell) => tell(e));
    }).finally(() => setRunning(--count.current));
  }, []);
  return [running > 0, run];
}
