import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Done takes the row away: the server answers with a list that no longer has it. The question after it stays, with what was typed.
const m = vi.hoisted(() => ({ completeTask: vi.fn(), moveTask: vi.fn(), prompt: vi.fn(), log: vi.fn(), at: { path: "/" } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => m.at.path, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/app/actions/tasks", () => ({ completeTask: m.completeTask, moveTask: m.moveTask, reopenTask: vi.fn(), deleteTask: vi.fn() }));
vi.mock("@/app/actions/leads", () => ({ getLeadStagePrompt: m.prompt, logLeadCall: vi.fn() }));
vi.mock("@/app/actions/calls", () => ({ correctCallOutcome: vi.fn() }));
vi.mock("@/app/actions/interactions", () => ({ logInteraction: m.log }));
vi.mock("@/app/actions/next-steps", () => ({ saveNextStepAction: vi.fn() }));

import { NeedList } from "@/app/(app)/_today/NeedList";
import type { Need } from "@/app/(app)/_today/needs";
import { SubTasks } from "@/app/(app)/tasks/[id]/SubTasks";
import type { TaskRow } from "@/app/(app)/tasks/task-row";
import { TaskGroups } from "@/app/(app)/tasks/TaskGroups";
import { TasksKanban } from "@/app/(app)/tasks/TasksKanban";
import { ContextTasksTab } from "@/components/ContextTasksTab";
import { NextStep } from "@/components/next-step/NextStep";
import { AfterDone } from "@/components/AfterDone";

const now = new Date("2027-01-12T09:00:00Z");
const task = (id: number, title: string, over: Partial<TaskRow> = {}): TaskRow => ({
  id, title, status: "created", type: "email", category: null, dueDate: now, completedAt: null, estimatedMinutes: null, description: null, companyId: 3, personId: null, leadId: 7, parentTaskId: null,
  company: { id: 3, name: "Minta Kft." }, person: null, _count: { subTasks: 0 }, ...over,
});
const need = (t: TaskRow) => ({ key: `t${t.id}`, name: "Minta Kft.", href: "/", when: "today", late: false, what: "", about: "", amount: null, verb: { do: "done", task: { ...t, context: "Minta Kft." } } }) as unknown as Need;
const needs = (rows: TaskRow[]) => <NeedList id="also" title="Also due" rows={rows.map(need)} all={false} allHref="/" count={rows.length} />;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const words = () => screen.findByPlaceholderText<HTMLTextAreaElement>(/What was said/);
const shell = (page: ReactNode) => <AfterDone>{page}</AfterDone>;

beforeEach(() => {
  vi.clearAllMocks(); m.at.path = "/";
  m.completeTask.mockResolvedValue({}); m.moveTask.mockResolvedValue({}); m.log.mockResolvedValue({ success: true });
  m.prompt.mockResolvedValue({ leadId: 7, currentStatus: "offer_sent", title: "Minta Kft.", statuses: [{ key: "offer_sent", label: "Offer sent", description: null }] });
});

describe("the question after Done stays when its row is gone", () => {
  const list = (tasks: TaskRow[]) => <TaskGroups tasks={tasks} now={now} />;
  it.each<[string, (rows: TaskRow[]) => ReactNode]>([
    ["the dashboard", needs],
    ["the task list", list],
    ["the task list whose last task it was: nothing in its place", (rows) => (rows.length > 0 ? list(rows) : <p>Nothing to do</p>)],
    ["the tasks of a company", (rows) => rows.length > 0 && <ContextTasksTab tasks={rows} companyId={3} />],
    ["the parts of a task", (rows) => rows.length > 0 && <SubTasks task={task(9, "All")} rows={rows} now={now} />],
  ])("%s", async (_, page) => {
    const { rerender } = render(shell(page([task(1, "Write to them")])));
    press("Done: Write to them");
    fireEvent.change(await words(), { target: { value: "They want a date" } });
    rerender(shell(page([])));
    expect(screen.queryByRole("button", { name: "Done: Write to them" })).toBeNull();
    expect((await words()).value).toBe("They want a date");
    // What was typed is saved, and the stage is asked after it.
    fireEvent.submit((await words()).closest("form")!);
    await waitFor(() => expect(m.log).toHaveBeenCalledTimes(1));
    expect((m.log.mock.calls[0][0] as FormData).get("notes")).toBe("They want a date");
    expect(await screen.findByText("Which stage should it move to?")).toBeTruthy();
  });

  it("the row is gone before the answer to the tick is read", async () => {
    let answer!: (r: object) => void;
    m.completeTask.mockReturnValue(new Promise((r) => { answer = r; }));
    const { rerender } = render(shell(needs([task(1, "Write to them")])));
    press("Done: Write to them");
    rerender(shell(needs([])));
    await act(async () => answer({}));
    expect(await words()).toBeTruthy();
  });

  it("the task board", async () => {
    const board = (tasks: TaskRow[]) => <TasksKanban tasks={tasks} totals={{ created: tasks.length, in_progress: 0, done: 0, cancelled: 0 }} deleted={false} now={now} />;
    const { rerender } = render(shell(board([task(1, "Write to them")])));
    fireEvent.dragStart(screen.getByText("Write to them").closest("article")!);
    fireEvent.drop(screen.getByRole("region", { name: "Done" }));
    fireEvent.change(await words(), { target: { value: "They want a date" } });
    rerender(shell(<p>Another picture</p>));
    expect((await words()).value).toBe("They want a date");
  });
});

describe("one question at a time", () => {
  it("a second task done while the first question is open waits for its turn, nothing typed is lost", async () => {
    let second!: (r: object) => void;
    render(shell(<TaskGroups tasks={[task(1, "First", { leadId: null }), task(2, "Second", { leadId: null, company: { id: 4, name: "Bakony Kft." } })]} now={now} />));
    m.completeTask.mockResolvedValueOnce({}).mockReturnValueOnce(new Promise((r) => { second = r; }));
    press("Done: First");
    press("Done: Second");
    fireEvent.change(await words(), { target: { value: "About the first" } });
    await act(async () => second({}));
    expect((await words()).value).toBe("About the first");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    press("Cancel");
    await waitFor(async () => expect((await words()).value).toBe(""));
    expect(screen.getByRole("dialog").textContent).toContain("Bakony Kft.");
  });

  it("the next step is asked after the call was written down, not on top of it", async () => {
    render(shell(<NextStep of={{ companyId: 3 }} name="Minta Kft." users={[]} me={1} steps={[{ id: 5, title: "Ask again", type: "call", due: null, ownerId: 1, owner: "Anna", companyId: 3, personId: null }]} />));
    press("Done");
    await words();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    press("Cancel");
    expect(await screen.findByText("Done. What comes next?")).toBeTruthy();
  });

  it("another page takes the question away", async () => {
    const { rerender } = render(shell(needs([task(1, "Write to them")])));
    press("Done: Write to them");
    await words();
    m.at.path = "/leads/7";
    rerender(shell(<p>The opportunity</p>));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe.each([
  ["a call", "call", "Call result"],
  ["anything else", "internal", "Which stage should it move to?"],
])("the question after %s does not load", (_, type, title) => {
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  it("says so and asks again", async () => {
    m.prompt.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    render(shell(needs([task(1, "Do it", { type })])));
    press("Done: Do it");
    expect((await screen.findByRole("alert")).textContent).toBe("The next question did not load.");
    expect(screen.getByRole("dialog").textContent).toContain("The task is done");
    press("Try again");
    expect(await screen.findByText(title)).toBeTruthy();
    expect(m.prompt).toHaveBeenCalledTimes(2);
    expect(m.completeTask).toHaveBeenCalledTimes(1);
  });
  it("can be left", async () => {
    m.prompt.mockRejectedValue(new TypeError("Failed to fetch"));
    render(shell(needs([task(1, "Do it", { type })])));
    press("Done: Do it");
    await screen.findByRole("alert");
    press("Not now");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
