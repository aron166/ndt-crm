export const INTERACTION_TYPE_LABEL: Record<string, string> = {
  call: "Phone call",
  email: "Email",
  meeting: "Meeting",
  site_visit: "Site visit",
  note: "Note",
};

export const INTERACTION_DIRECTION_LABEL: Record<string, string> = {
  outbound: "Outbound",
  inbound: "Inbound",
};

export function interactionTypeLabel(type: string | null): string {
  if (!type) return "Unknown";
  return INTERACTION_TYPE_LABEL[type] ?? type;
}

export function interactionDirectionLabel(direction: string | null): string {
  if (!direction) return "";
  return INTERACTION_DIRECTION_LABEL[direction] ?? direction;
}

/** What came of it. A key the app wrote ("no_answer") reads as words; what a person typed stays as typed. */
export function interactionOutcomeLabel(outcome: string | null): string {
  if (!outcome) return "";
  if (!/^[a-z]+(_[a-z]+)+$/.test(outcome)) return outcome;
  const words = outcome.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}

// Task types (call/email/meeting/field_visit/document/internal) that, on
// completion, correspond to a loggable interaction. Maps the task type to the
// interaction type used by LogInteractionModal. Non-communication task types
// (document, internal) intentionally have no mapping → no prompt.
export const TASK_TYPE_TO_INTERACTION_TYPE: Record<string, string> = {
  call: "call",
  email: "email",
  meeting: "meeting",
  field_visit: "site_visit",
};

export function taskTypeToInteractionType(taskType: string | null): string | null {
  if (!taskType) return null;
  return TASK_TYPE_TO_INTERACTION_TYPE[taskType] ?? null;
}

/**
 * After completing a task, should we offer to log an interaction?
 * Only for communication-type tasks that are tied to a company or person
 * (an interaction needs a subject to attach to).
 */
export function shouldLogInteractionOnComplete(task: {
  type: string | null;
  companyId: number | null;
  personId: number | null;
}): boolean {
  return (
    taskTypeToInteractionType(task.type) !== null &&
    (task.companyId != null || task.personId != null)
  );
}

/**
 * After completing a task, must we ASK which stage the lead is in now?
 *
 * Péter's rule (BRIEFING addendum 2026-09-07 P0 #4, restated as BACKLOG item 6
 * / raw42 #3): ticking a task off must never advance the card by itself, it is
 * ambiguous, so it asks. Nothing in the code advances a lead when a task is
 * completed, and that stays true; this decides where the QUESTION appears.
 *
 * Any task that serves a lead qualifies, not just call tasks. The case that
 * was missing: `logLeadCallOutcome` creates the demo booking as a `meeting`
 * task, and the demo happening is exactly the moment the card should move.
 * Ticking it off asked nothing, so the lead sat in `demo_aron` forever.
 *
 * A task with no lead has no stage to ask about, and falls through to
 * `shouldLogInteractionOnComplete` instead.
 */
export function shouldPromptLeadStageOnComplete(task: { leadId?: number | null }): boolean {
  return task.leadId != null;
}

export type CompletionPrompt = "log" | "stage" | "callResult";

/** Starts the title of the task that asks what a call already on the lead meant: AUTO_OUTCOME_LABELS.confirmTaskTitle, not
 *  imported because that file brings the validation library into every page with tasks. A test holds the two together. */
export const CONFIRM_CALL_TITLE = "Kimenetel megerősítése";

/**
 * Which prompt(s) a completed task raises, in order. A lead's call asks for the
 * call result: that one answer logs the call on the lead, sets its next date
 * and moves the stage, so nothing else is asked. Every other lead-linked,
 * loggable type gets the log prompt first, then the stage prompt, sequential
 * rather than stacked. The question about a call that is saved already is not a
 * call itself: logged again it would count twice and close the calls agreed
 * since, so it asks for the stage only. A task with no lead falls back to the plain
 * log-or-nothing rule.
 */
export function completionPromptsFor(task: {
  type: string | null;
  companyId: number | null;
  personId: number | null;
  leadId?: number | null;
  title?: string | null;
}): CompletionPrompt[] {
  const loggable = shouldLogInteractionOnComplete(task);
  if (shouldPromptLeadStageOnComplete(task)) {
    if (task.type === "call") return [task.title?.startsWith(CONFIRM_CALL_TITLE) ? "stage" : "callResult"];
    return loggable ? ["log", "stage"] : ["stage"];
  }
  return loggable ? ["log"] : [];
}

export interface LogInteractionInput {
  type?: string;
  notes?: string;
  occurredAt?: string;
  direction?: string;
  outcome?: string;
  companyId?: number | null;
  personId?: number | null;
}

export function validateInteractionInput(input: LogInteractionInput): string | null {
  if (!input.type?.trim()) return "Type is required";
  if (!input.notes?.trim()) return "Note is required";
  if (!input.occurredAt) return "Date is required";
  return null;
}
