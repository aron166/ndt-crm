"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { NewMenu } from "@/components/layout/NewMenu";
import s from "./add-new.module.css";

const TaskModal = dynamic(() => import("../tasks/TaskModal").then((m) => m.TaskModal), { ssr: false });
const CreateLeadDialog = dynamic(() => import("../leads/CreateLeadButton").then((m) => m.CreateLeadDialog), { ssr: false });

/** What the dashboard starts: two buttons, on a phone one plus with the same two in it. The forms come with the first click. */
export function AddNew({ off }: { /** The page is still loading: a form opened now would go with the loading page. */ off?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState<"task" | "sale" | null>(null), [loaded, setLoaded] = useState({ task: false, sale: false });
  const start = (what: "task" | "sale") => { setLoaded((l) => ({ ...l, [what]: true })); setOpen(what); };
  return (
    <>
      <button type="button" className={`btn ${s.word}`} disabled={off} onClick={() => start("task")}><Plus aria-hidden />Task</button>
      <button type="button" className={`btn primary ${s.word}`} disabled={off} onClick={() => start("sale")}><Plus aria-hidden />New opportunity</button>
      <span className={s.plus}><NewMenu off={off} onNewTask={() => start("task")} onNewSale={() => start("sale")} /></span>
      {loaded.task && <TaskModal open={open === "task"} onClose={() => { setOpen(null); router.refresh(); }} />}
      {loaded.sale && <CreateLeadDialog open={open === "sale"} onClose={() => setOpen(null)} />}
    </>
  );
}
