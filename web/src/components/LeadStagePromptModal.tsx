"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { getLeadStagePrompt } from "@/app/actions/leads";
import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { en } from "@/lib/en";

// Péter's rule (BRIEFING addendum 2026-09-07 P0 #4): "ticking a task must NOT
// silently advance the stage — it's ambiguous → prompt for the phase". So
// completing a lead call task asks, it never guesses: keep the stage, or pick.
//
// The card→task direction is the server's job (changeLeadStatus completes the
// open callback task); this is only the task→card direction.

type Prompt = Awaited<ReturnType<typeof getLeadStagePrompt>>;

export function LeadStagePromptModal({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState<Prompt | undefined>(undefined);
  const [picked, setPicked] = useState<string | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending] = useTransition();

  useEffect(() => {
    let alive = true;
    getLeadStagePrompt(taskId).then((p) => {
      if (!alive) return;
      setPrompt(p);
      // A task on a closed/absent lead has nothing to ask about — don't nag.
      if (p === null) onClose();
      else setPicked(p.currentStatus);
    });
    return () => { alive = false; };
  }, [taskId, onClose]);

  if (!prompt) return null;

  const unchanged = picked === prompt.currentStatus;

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
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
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
              <input type="radio" name="stage" checked={picked === s.key} onChange={() => setPicked(s.key)} />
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

        {error && <p className="text-sm" style={{ color: "var(--ui-danger-text)" }}>{error}</p>}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Keep it where it is
          </Button>
          <Button type="button" onClick={handleSave} disabled={pending || unchanged}>
            {pending ? "Saving…" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
