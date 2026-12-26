"use client";

import { taskTypeToInteractionType, type CompletionPrompt } from "@/lib/interactions";
import { LeadCallPromptModal } from "./LeadCallPromptModal";
import { LeadStagePromptModal } from "./LeadStagePromptModal";
import { LogInteractionModal } from "./LogInteractionModal";
import type { CompletableTask } from "./useTaskCompletion";

/** The window of one question after a finished task. */
export function AfterDoneWindow({ task, prompt, onClose }: { task: CompletableTask; prompt: CompletionPrompt; onClose: () => void }) {
  if (prompt === "callResult") return <LeadCallPromptModal taskId={task.id} onClose={onClose} />;
  if (prompt === "stage") return <LeadStagePromptModal taskId={task.id} onClose={onClose} />;
  return (
    <LogInteractionModal open onClose={onClose} companyId={task.companyId} personId={task.personId} companyName={task.companyName} personName={task.personName}
      defaultType={taskTypeToInteractionType(task.type) ?? undefined} />
  );
}
