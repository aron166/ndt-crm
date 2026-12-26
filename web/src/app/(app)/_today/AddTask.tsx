"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import s from "./add-task.module.css";

const TaskModal = dynamic(() => import("../tasks/TaskModal").then((m) => m.TaskModal), { ssr: false });

/** The quiet button of the dashboard. On a phone it keeps its word: the plus alone is a new opportunity. The form comes with the first click. */
export function AddTask() {
  const router = useRouter();
  const [open, setOpen] = useState<boolean | null>(null);
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}><span className={s.add}><Plus aria-hidden />Task</span></button>
      {open != null && <TaskModal open={open} onClose={() => { setOpen(false); router.refresh(); }} />}
    </>
  );
}
