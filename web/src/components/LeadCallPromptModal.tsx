"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getLeadStagePrompt } from "@/app/actions/leads";
import { CallOutcomeModal } from "@/app/(app)/leads/CallOutcomeModal";

/**
 * A lead's call task was ticked off: ask how the call went, in the same "Hívás eredménye" window as on the board. The result
 * is what puts the call on the lead and gives it its next date; the stage follows from it.
 */
export function LeadCallPromptModal({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const router = useRouter();
  const [lead, setLead] = useState<Awaited<ReturnType<typeof getLeadStagePrompt>>>(null);

  useEffect(() => {
    let alive = true;
    getLeadStagePrompt(taskId).then((p) => {
      if (!alive) return;
      // A closed or missing lead has nothing to ask about.
      if (p === null) onClose();
      else setLead(p);
    });
    return () => { alive = false; };
  }, [taskId, onClose]);

  if (!lead) return null;
  return <CallOutcomeModal open onClose={onClose} leadId={lead.leadId} stage={lead.currentStatus} title={lead.title} onLogged={() => router.refresh()} />;
}
