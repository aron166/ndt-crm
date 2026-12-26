"use client";

import { MoreHorizontal } from "lucide-react";
import { useCan } from "@/components/access/Access";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Move } from "@/lib/leads/next-move";

/** Everything else that can be done with the opportunity. */
export function LeadMenu(p: {
  moves: Move[]; canMove: boolean; canClose: boolean; deleting: boolean;
  onRun: (m: Move) => void; onEdit: () => void; onOwner: () => void; onStage: () => void; onClose: () => void; onDelete: () => void;
}) {
  const canDelete = useCan("records.delete");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="btn ghost icon" aria-label="Opportunity actions" /* own name, the nav already has More */><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
        {p.moves.map((m) => <DropdownMenuItem key={m.key} onClick={() => p.onRun(m)}>{m.hint ? `${m.label}: ${m.hint}` : m.label}</DropdownMenuItem>)}
        {p.moves.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onClick={p.onEdit}>Edit</DropdownMenuItem>
        <DropdownMenuItem onClick={p.onOwner}>Change owner</DropdownMenuItem>
        {p.canMove && <DropdownMenuItem onClick={p.onStage}>Change stage</DropdownMenuItem>}
        {p.canClose && <DropdownMenuItem onClick={p.onClose}>Close as lost</DropdownMenuItem>}
        {canDelete && <><DropdownMenuSeparator /><DropdownMenuItem disabled={p.deleting} onClick={p.onDelete}>{p.deleting ? "Deleting…" : "Delete"}</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
