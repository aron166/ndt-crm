"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { deleteTask } from "@/app/actions/tasks";
import { HeaderSave } from "@/components/frame/HeaderSave";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NOT_SAVED, useBusy } from "@/lib/use-busy";

/** What is rarely done with a task. On a phone this is the only way to delete one: the rows of the list have no room for it. */
export function TaskMenu({ id }: { id: number }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, run] = useBusy(() => setError(NOT_SAVED));
  const remove = () => {
    if (!confirm("Delete this task?")) return;
    setError(null);
    run(async () => {
      const res = await deleteTask(id);
      if (res?.error) setError(res.error); else router.push("/tasks");
    });
  };
  return (
    <HeaderSave error={error}>
      <DropdownMenu>
        <DropdownMenuTrigger className="btn ghost icon" aria-label="Task actions"><MoreHorizontal aria-hidden /></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          <DropdownMenuItem variant="destructive" disabled={busy} onClick={remove}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </HeaderSave>
  );
}
