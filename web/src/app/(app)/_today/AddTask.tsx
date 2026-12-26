"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ListPlus } from "lucide-react";

const TaskModal = dynamic(() => import("../tasks/TaskModal").then((m) => m.TaskModal), { ssr: false });

/** The quiet button of the dashboard. The form comes with the first click. */
export function AddTask() {
  const router = useRouter();
  const [open, setOpen] = useState<boolean | null>(null);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><ListPlus aria-hidden />Task</button>
      {open != null && <TaskModal open={open} onClose={() => { setOpen(false); router.refresh(); }} />}
    </>
  );
}
