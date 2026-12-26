"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "@/components/ui/FormError";

/** The task is saved, only the question after it did not come. */
export function QuestionFailed({ loading, onAgain, onClose }: { loading: boolean; onAgain: () => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>The task is done</DialogTitle></DialogHeader>
        <FormError>The next question did not load.</FormError>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Not now</Button>
          <Button type="button" onClick={onAgain} disabled={loading}>{loading ? "Loading…" : "Try again"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
