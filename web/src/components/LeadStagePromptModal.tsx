"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { en } from "@/lib/en";
import { QuestionFailed } from "./QuestionFailed";
import { useStagePrompt } from "./useStagePrompt";

// Péter's rule (BRIEFING addendum 2026-09-07 P0 #4): "ticking a task must NOT
// silently advance the stage — it's ambiguous → prompt for the phase". So
// completing a lead call task asks, it never guesses: keep the stage, or pick.
//
// The card→task direction is the server's job (changeLeadStatus completes the
// open callback task); this is only the task→card direction.

export function LeadStagePromptModal({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const router = useRouter();
  const { prompt, failed, loading, again } = useStagePrompt(taskId, onClose);
  const [chosen, setChosen] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);

  if (!prompt) return failed ? <QuestionFailed loading={loading} onAgain={again} onClose={onClose} /> : null;

  const picked = chosen ?? prompt.currentStatus, unchanged = picked === prompt.currentStatus;

  // W2: a move needs its details (next action, reason, offer type), so the pick
  // hands over to the shared move dialog instead of moving bare.
  function handleSave() {
    if (!prompt || !picked || unchanged) { onClose(); return; }
    setMoveTo(picked);
  }

  if (moveTo) {
    return (
      <LeadMoveDialog
        leadId={prompt.leadId}
        from={prompt.currentStatus}
        target={moveTo}
        targetLabel={en(prompt.statuses.find((s) => s.key === moveTo)?.label ?? moveTo)}
        onClose={() => setMoveTo(null)}
        onMoved={() => { onClose(); router.refresh(); }}
      />
    );
  }

  const pickedDescription = prompt.statuses.find((s) => s.key === picked)?.description ?? null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Which stage should it move to?</DialogTitle>
          <p className="text-sm" style={{ color: "var(--ui-text-muted)" }}>{en(prompt.title)}</p>
        </DialogHeader>

        <div className="space-y-2">
          {prompt.statuses.map((s) => (
            <label
              key={s.key}
              className="flex items-center gap-2"
              style={{
                fontSize: 14, cursor: "pointer", padding: "6px 10px", borderRadius: "var(--ui-radius-control)",
                border: `1px solid ${picked === s.key ? "var(--ui-mark)" : "var(--ui-border)"}`,
                background: picked === s.key ? "var(--ui-hover)" : "transparent",
              }}
            >
              <input type="radio" name="stage" checked={picked === s.key} onChange={() => setChosen(s.key)} />
{en(s.label)}
              {s.key === prompt.currentStatus && (
                <span style={{ fontSize: 12, color: "var(--ui-text-muted)" }}>· current</span>
              )}
            </label>
          ))}
        </div>

        {pickedDescription && (
          <div style={{ fontSize: 12, color: "var(--ui-text-muted)", whiteSpace: "pre-wrap", background: "var(--ui-surface-muted)", border: "1px solid var(--ui-border)", borderRadius: "var(--ui-radius-control)", padding: "8px 10px", lineHeight: 1.5, maxHeight: 160, overflowY: "auto" }}>
            {en(pickedDescription)}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Keep it where it is
          </Button>
          <Button type="button" onClick={handleSave} disabled={unchanged}>
            Move
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
