"use client";

import { useState, type ReactNode } from "react";
import { FormError } from "@/components/ui/FormError";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

type Id = number;
type Answer = { error?: string } | void | undefined;

/**
 * Saves of the rows of a list: `save(id, work, undo)`. One that fails is taken back by `undo` and said on its own row (`said(id)`),
 * until the next try of that row.
 */
export function useRowSave(): { busy: boolean; save: (id: Id, work: () => Promise<Answer>, undo?: () => void) => void; said: (id: Id) => ReactNode } {
  const [failed, setFailed] = useState<Record<Id, string | undefined>>({});
  const [busy, run] = useBusy(() => {}); // said on the row
  const say = (id: Id, error?: string) => setFailed((was) => ({ ...was, [id]: error }));
  const save = (id: Id, work: () => Promise<Answer>, undo?: () => void) => {
    say(id);
    run(async () => {
      let error: string | undefined = NOT_SAVED;
      try { error = (await work())?.error; } finally { if (error) { undo?.(); say(id, error); } }
    });
  };
  return { busy, save, said: (id) => failed[id] && <FormError>{failed[id]}</FormError> };
}
