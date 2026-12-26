"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

export interface DeleteCascade {
  company: boolean;
  person: boolean;
}

interface Props {
  open: boolean;
  /** What kind of card is being deleted — only changes the wording. */
  kind: "lead" | "deal";
  /** Card label shown in the prompt (service interest / deal title). */
  label: string;
  company?: { name: string } | null;
  person?: { name: string } | null;
  onConfirm: (cascade: DeleteCascade) => void;
  onClose: () => void;
}

export function DeleteCardDialog({ open, kind, label, company, person, onConfirm, onClose }: Props) {
  const [delCompany, setDelCompany] = useState(false);
  const [delPerson, setDelPerson] = useState(false);

  // Reset the cascade choices whenever a fresh card is opened.
  useEffect(() => {
    if (open) { setDelCompany(false); setDelPerson(false); }
  }, [open]);

  const cardWord = kind === "lead" ? "lead card" : "job";

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{kind === "lead" ? "Delete lead card" : "Delete job"}</DialogTitle>
        </DialogHeader>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <p style={{ margin: 0, fontSize: 14, color: "var(--ui-text-muted)" }}>
            Delete this {cardWord}: <strong style={{ color: "var(--ui-text)" }}>{label}</strong>?
          </p>

          {(company || person) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p style={{ margin: 0, fontSize: 14, color: "var(--ui-text-muted)" }}>
                By default only the card is removed. Linked records can also be deleted
                (they can be restored):
              </p>
              {company && (
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--ui-text-muted)" }}>
                  <input type="checkbox" checked={delCompany} onChange={(e) => setDelCompany(e.target.checked)} />
                  Also delete the company <strong style={{ color: "var(--ui-text)" }}>{company.name}</strong>
                </label>
              )}
              {person && (
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--ui-text-muted)" }}>
                  <input type="checkbox" checked={delPerson} onChange={(e) => setDelPerson(e.target.checked)} />
                  Also delete the person <strong style={{ color: "var(--ui-text)" }}>{person.name}</strong>
                </label>
              )}
            </div>
          )}

          <p style={{ margin: 0, fontSize: 14, color: "var(--ui-text-muted)" }}>
            Interactions are kept (the log can only be added to).
            {delCompany && " The company also disappears from all its other links: it can be restored later."}
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="button" variant="destructive" className="bg-[var(--ui-danger)] text-[var(--ui-on-danger)] border-transparent hover:bg-[var(--ui-danger)]" onClick={() => onConfirm({ company: delCompany, person: delPerson })}>
Delete
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
