"use client";

import { useRouter } from "next/navigation";
import { CallOutcomeModal } from "@/app/(app)/leads/CallOutcomeModal";
import { QuestionFailed } from "./QuestionFailed";
import { useStagePrompt } from "./useStagePrompt";

/**
 * A lead's call task was ticked off: ask how the call went, in the same "Call result" window as on the board. The result
 * is what puts the call on the lead and gives it its next date; the stage follows from it.
 */
export function LeadCallPromptModal({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const router = useRouter();
  const { prompt: lead, failed, loading, again } = useStagePrompt(taskId, onClose);
  if (!lead) return failed ? <QuestionFailed loading={loading} onAgain={again} onClose={onClose} /> : null;
  return <CallOutcomeModal open onClose={onClose} leadId={lead.leadId} stage={lead.currentStatus} title={lead.title} onLogged={() => router.refresh()} />;
}
