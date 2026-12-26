import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AuditLogTab } from "@/components/AuditLogTab";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { Columns } from "@/components/frame/Columns";
import { Fact } from "@/components/frame/Fact";
import { Facts } from "@/components/frame/Facts";
import { PageHeader } from "@/components/frame/PageHeader";
import { Section } from "@/components/frame/Section";
import { Sheet } from "@/components/frame/Sheet";
import { Who } from "@/components/customer/Who";
import { Mark, type MarkTone } from "@/components/Mark";
import { EntityTags } from "@/components/tags/EntityTags";
import { currentTenantId } from "@/lib/access/current";
import { en } from "@/lib/en";
import { familyFirst, formatDateTime } from "@/lib/utils";
import { isOver, STATUS_LABEL, TYPE_LABEL } from "../labels";
import { loadTask } from "../load";
import { wordsOf } from "../task-row";
import { whenDue } from "../days";
import { SubTasks } from "./SubTasks";
import { EditTask, FinishTask } from "./TaskActions";
import s from "../tasks.module.css";

type Props = { params: Promise<{ id: string }> };
const TONE: Record<string, MarkTone> = { in_progress: "working", done: "accepted", cancelled: "lost" };

const read = cache(async (id: string) => (/^\d+$/.test(id) ? loadTask(await currentTenantId(), Number(id)) : null));
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const task = await read((await params).id);
  return { title: task ? en(task.title) : "Task" };
}

const due = (at: Date, now: Date) => { const d = whenDue(at, now); return <span className={d.late ? s.late : undefined}>{d.text}</span>; };

export default async function TaskPage({ params }: Props) {
  const task = await read((await params).id);
  if (!task) notFound();
  const now = new Date();
  const person = familyFirst(task.person);
  const { subTasks, parentTask, actualMinutes, work, lead } = task;
  return (
    <>
      <PageHeader at="/tasks" named record={wordsOf(task)} quiet={<EditTask task={task} />} main={<FinishTask task={task} />} />
      <Sheet>
        <Band label="The task" cols="minmax(0, 1fr)">
          <BandPart>
            <Who
              step={<p className={s.state}><Mark tone={TONE[task.status]}>{STATUS_LABEL[task.status] ?? task.status}</Mark>{isOver(task.status) ? task.completedAt && <span>{formatDateTime(task.completedAt)}</span> : task.dueDate && due(task.dueDate, now)}</p>}
              name={wordsOf(task)}
              sub={(task.company || person) && <>{task.company && <Link href={`/companies/${task.company.id}`}>{task.company.name}</Link>}{task.company && person && ", "}{person && <Link href={`/persons/${task.person!.id}`}>{person}</Link>}</>}
            />
          </BandPart>
        </Band>
        <Columns label="About the task" side={
          <>
            <Section title="About">
              <Facts>
                {task.dueDate && <Fact label="Due">{formatDateTime(task.dueDate)}</Fact>}
                <Fact label="Type">{TYPE_LABEL[task.type ?? "internal"] ?? task.type}</Fact>
                {task.category && <Fact label="Category">{task.category === "revenue_generating" ? "Brings in money" : task.category === "non_revenue" ? "Other" : task.category}</Fact>}
                {task.assignedTo && <Fact label="Owner">{task.assignedTo.name}</Fact>}
                {lead && <Fact label="Opportunity"><Link href={`/leads/${lead.id}`}>{lead.subject ? en(lead.subject) : "Open"}</Link></Fact>}
                {work && <Fact label="Job"><Link href={`/work/${work.id}`}>{en(work.title)}</Link></Fact>}
                {parentTask && <Fact label="Part of"><Link href={`/tasks/${parentTask.id}`}>{en(parentTask.title)}</Link></Fact>}
                {task.estimatedMinutes != null && <Fact label="Planned">{task.estimatedMinutes} min</Fact>}
                {actualMinutes != null && <Fact label="Took">{actualMinutes} min</Fact>}
              </Facts>
            </Section>
            <Section title="Tags"><EntityTags type="task" id={task.id} /></Section>
          </>
        }>
          {task.description && <Section title="Description"><p className={s.text}>{en(task.description)}</p></Section>}
          <SubTasks task={task} rows={subTasks} now={now} />
          <Section title="History"><AuditLogTab type="task" id={task.id} /></Section>
        </Columns>
      </Sheet>
    </>
  );
}
