"use client";

import { MoreHorizontal } from "lucide-react";
import { useCan } from "@/components/access/Access";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

/** The one rare thing on a company or a person. Nothing for whoever may not delete. */
export function CustomerMenu({ label, remove, pending, onDelete }: { /** "Company actions" */ label: string; /** "Delete the company" */ remove: string; pending: boolean; onDelete: () => void }) {
  if (!useCan("records.delete")) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="btn ghost icon" aria-label={label}><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72"><DropdownMenuItem disabled={pending} onClick={onDelete}>{remove}</DropdownMenuItem></DropdownMenuContent>
    </DropdownMenu>
  );
}
