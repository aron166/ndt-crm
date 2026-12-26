"use client";

import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { WorkMove } from "@/lib/work/work";

/** Everything else that can be done with the job. */
export function WorkMenu({ moves, leadId, pending, onGo }: { moves: WorkMove[]; leadId: number; pending: boolean; onGo: (m: WorkMove) => void }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="btn ghost icon" aria-label="Job actions"><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56 max-w-72">
        {moves.map((m) => <DropdownMenuItem key={m.key} disabled={pending} onClick={() => onGo(m)}>{m.label}</DropdownMenuItem>)}
        <DropdownMenuItem onClick={() => router.push(`/leads/${leadId}`)}>Open the opportunity</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
