import Link from "next/link";
import { Columns3, List } from "lucide-react";
import { DotDays } from "@/components/frame/DotDays";
import { Band } from "@/components/frame/Band";
import { BandPart } from "@/components/frame/BandPart";
import { FilterRow } from "@/components/frame/FilterRow";
import { PageHeader } from "@/components/frame/PageHeader";
import { Pager } from "@/components/frame/Pager";
import { Sheet } from "@/components/frame/Sheet";
import { Sum } from "@/components/frame/Sum";
import { Switch } from "@/components/frame/Switch";
import { UrlPick } from "@/components/UrlPick";
import { currentTenantId } from "@/lib/access/current";
import { dotDays, readDue } from "./days";
import { loadTasks, newestDone, PAGE_SIZE } from "./load";
import { NewTaskButton } from "./NewTaskButton";
import { readView } from "./plan";
import { TaskGroups } from "./TaskGroups";
import { TasksKanban } from "./TasksKanban";
import s from "./tasks.module.css";

export const metadata = { title: "Tasks" };

type Ask = Record<"status" | "due" | "view" | "owner" | "page", string | undefined>;

export default async function TasksPage({ searchParams }: { searchParams: Promise<Ask> }) {
  const tenantId = await currentTenantId();
  const params = await searchParams;
  const now = new Date();
  const board = params.view === "kanban";
  // A day is a day of what is open.
  const view = readView(params.status), due = view === "open" ? readDue(params.due, now) : null, owner = params.owner ?? "";
  const asked = Number.parseInt(params.page ?? "1", 10);
  const list = await loadTasks(tenantId, { view, due, owner }, Number.isFinite(asked) ? Math.max(1, asked) : 1, now), { counts } = list;
  // Beside what is open the board has a column for what is done: its newest cards.
  const done = board && view === "open" && !due ? await newestDone(tenantId, owner) : [];

  // The list and the board are two pictures of the same views: every address keeps the picture.
  const href = (to: Partial<Ask>) => { const q = new URLSearchParams(Object.entries({ view: board ? "kanban" : "", owner, ...to }).filter((e): e is [string, string] => !!e[1])).toString(); return q ? `/tasks?${q}` : "/tasks"; };
  const here = { status: view === "open" ? undefined : view, due: due ?? undefined };
  const owners = list.owners.length > 1 || owner ? <UrlPick label="Owner" param="owner" value={owner} options={[...list.owners, { value: "none", label: "Nobody" }]} /> : undefined;
  const pictures = <Switch label="Show as" current={board ? "kanban" : "list"} items={[{ key: "list", label: "List", href: href({ ...here, view: "" }), icon: <List aria-hidden /> }, { key: "kanban", label: "Board", href: href({ ...here, view: "kanban" }), icon: <Columns3 aria-hidden /> }]} />;

  return (
    <>
      <PageHeader at="/tasks" main={<NewTaskButton />} />
      <Sheet>
        <Band label="What there is to do" cols="184px minmax(0, 1fr)">
          <BandPart title="Open">
            <Sum value={String(counts.open)} unit={null} />
            <p className={s.sub}>{counts.late > 0 ? <Link href={href({ due: "late" })}>{counts.late} late</Link> : "None late"}</p>
          </BandPart>
          <BandPart title="By day">
            <DotDays label="Open tasks by day" current={due} days={dotDays(list.open, now, (key) => href({ due: key === due ? undefined : key }))} />
          </BandPart>
        </Band>
        <FilterRow
          label="Status" current={due === "week" ? "week" : due ? "" : view} active={owner ? 1 : 0} filters={owners} end={pictures}
          views={[
            { key: "open", label: "Open", href: href({}), count: counts.open }, { key: "week", label: "This week", href: href({ due: "week" }), count: counts.week },
            { key: "done", label: "Done", href: href({ status: "done" }), count: counts.done }, { key: "all", label: "All", href: href({ status: "all" }), count: counts.all },
          ]}
        />
        {board ? <TasksKanban tasks={[...list.tasks, ...done]} totals={list.columns} deleted={view === "all"} now={now} />
          : list.tasks.length === 0 ? <p className={s.empty}>{due || owner || view === "done" ? <>No tasks here. <Link href="/tasks" className="btn-text">Show all open</Link></> : "Nothing to do. New task adds one."}</p>
          : <TaskGroups tasks={list.tasks} now={now} totals={list.groups} />}
        <Pager page={list.page} size={PAGE_SIZE} total={list.total} href={(page) => href({ ...here, page: String(page) })} />
      </Sheet>
    </>
  );
}
