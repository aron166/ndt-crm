"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { completionPromptsFor, type CompletionPrompt } from "@/lib/interactions";
import type { CompletableTask } from "./useTaskCompletion";

const load = () => import("./AfterDoneWindow");
/** Called where tasks are ticked, so the window is there at the first tick; no other page loads it. */
export const loadAfterDone = () => { load().catch(() => {}); }; // the window itself asks again
const AfterDoneWindow = dynamic(() => load().then((m) => m.AfterDoneWindow), { ssr: false });

type Ask = (task: CompletableTask, then?: () => void) => void;
interface Question { task: CompletableTask; prompt: CompletionPrompt; then?: () => void }

const AfterDoneContext = createContext<Ask>((_task, then) => then?.());
/** Asks what a finished task leaves open: `ask(task, then)`; `then` runs after the last answer, or at once when there is nothing to ask. */
export const useAfterDone = () => useContext(AfterDoneContext);

/**
 * The questions after a finished task, one at a time: how the call went, what was said, which stage. They stand here, above every page,
 * because Done takes the task out of its list: a window owned by the row, or by a list that is empty now, would close under the words
 * somebody is typing. Another page takes them away.
 */
export function AfterDone({ children }: { children: ReactNode }) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const path = usePathname(), [at, setAt] = useState(path);
  if (at !== path) { setAt(path); setQuestions([]); }

  const ask = useCallback<Ask>((task, then) => {
    const prompts = completionPromptsFor(task);
    if (prompts.length === 0) return then?.();
    setQuestions((q) => [...q, ...prompts.map((prompt, i) => ({ task, prompt, then: i === prompts.length - 1 ? then : undefined }))]);
  }, []);

  const [now] = questions;
  // The same function as long as the question is the same: the windows have it in an effect.
  const close = useCallback(() => { setQuestions((q) => q.filter((x) => x !== now)); now?.then?.(); }, [now]);
  return (
    <AfterDoneContext value={ask}>
      {children}
      {now && <AfterDoneWindow key={`${now.task.id} ${now.prompt}`} task={now.task} prompt={now.prompt} onClose={close} />}
    </AfterDoneContext>
  );
}
