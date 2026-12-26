"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SuppressionForm } from "./SuppressionForm";

/** The main button of the list, or a quiet one in the empty list, and the form it opens. */
export function AddSuppression({ quiet = false }: { quiet?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={quiet ? "btn" : "btn primary"} onClick={() => setOpen(true)}><Plus aria-hidden />{quiet ? "Add an address" : "Add"}</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Do not contact</DialogTitle></DialogHeader>
          <SuppressionForm onClose={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  );
}
