import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// A tick, a move or a delete that was not saved: the row goes back to what it was, and says so itself.
const save = vi.hoisted(() => vi.fn(async (): Promise<unknown> => ({})));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/components/access/Access", () => ({ useCan: () => true }));
vi.mock("@/app/actions/tasks", () => ({ completeTask: save, reopenTask: save, deleteTask: save, moveTask: save }));
vi.mock("@/app/actions/leads", () => ({ deleteLead: save, reorderLeadStatuses: save, deleteLeadStatus: save, upsertLeadStatus: save, createLeadStatus: save, seedDefaultLeadStatuses: save, getLeadStagePrompt: save }));
vi.mock("@/components/DeleteCardDialog", () => ({ DeleteCardDialog: ({ open, onConfirm }: { open: boolean; onConfirm: (c: object) => void }) => (open ? <button onClick={() => onConfirm({})}>Yes, delete</button> : null) }));

import { TickDone } from "@/app/(app)/_today/TickDone";
import { LeadsKanban } from "@/app/(app)/leads/LeadsKanban";
import type { Lead } from "@/app/(app)/leads/LeadCard";
import { LeadStatusSetupClient } from "@/app/(app)/leads/setup/LeadStatusSetupClient";
import { TaskGroups } from "@/app/(app)/tasks/TaskGroups";
import type { TaskRow } from "@/app/(app)/tasks/task-row";
import { TasksKanban } from "@/app/(app)/tasks/TasksKanban";
import { SubTasks } from "@/app/(app)/tasks/[id]/SubTasks";
import { FinishTask } from "@/app/(app)/tasks/[id]/TaskActions";
import { TaskMenu } from "@/app/(app)/tasks/[id]/TaskMenu";
import { ContextTasksTab } from "@/components/ContextTasksTab";

const now = new Date("2027-01-12T09:00:00Z");
const task = (id: number, title: string, status = "created"): TaskRow => ({
  id, title, status, type: "internal", category: null, dueDate: now, completedAt: null, estimatedMinutes: null, description: null, companyId: null, personId: null, leadId: null, parentTaskId: null,
  company: null, person: null, _count: { subTasks: 0 },
});
const two = [task(1, "First"), task(2, "Second")];
const rowOf = (text: string) => screen.getByText(text).closest("tr")!;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); vi.stubGlobal("confirm", () => true); });

describe.each([
  ["does not arrive", async () => { throw new TypeError("Failed to fetch"); }, "Could not save. Try again."],
  ["is refused", async () => ({ error: "Not allowed" }), "Not allowed"],
])("a save that %s", (_, answer, words) => {
  beforeEach(() => { save.mockImplementation(answer); });
  const says = async () => { const line = await screen.findByRole("alert"); expect(line.textContent).toBe(words); return line; };

  it.each([
    ["the task list", () => <TaskGroups tasks={two} now={now} />],
    ["the parts of a task", () => <SubTasks task={task(9, "All")} rows={two} now={now} />],
    ["the tasks of a company", () => <ContextTasksTab tasks={two} companyId={3} />],
  ])("a tick in %s: open again, the words under its own row", async (_n, view) => {
    render(view());
    press("Done: Second");
    const line = await says();
    expect(rowOf("Second").nextElementSibling).toBe(line.closest("tr"));
    await waitFor(() => expect((screen.getByRole("button", { name: "Done: Second" }) as HTMLButtonElement).disabled).toBe(false));
    // The next try of the same row takes the old words away.
    save.mockImplementation(async () => undefined);
    press("Done: Second");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
  it("a delete, and an opening again, in the task list", async () => {
    const { unmount } = render(<TaskGroups tasks={two} now={now} />);
    fireEvent.click(within(rowOf("First")).getByRole("button", { name: "Delete" }));
    const line = await says();
    expect(rowOf("First").nextElementSibling).toBe(line.closest("tr"));
    unmount();
    render(<TaskGroups tasks={[task(4, "Old", "done")]} now={now} />);
    press("Reopen: Old");
    await says();
  });
  it("a card of the task board goes back to its column", async () => {
    render(<TasksKanban tasks={two} totals={{ created: 2, in_progress: 0, done: 0, cancelled: 0 }} deleted={false} now={now} />);
    fireEvent.dragStart(screen.getByText("Second").closest("article")!);
    fireEvent.drop(screen.getByRole("region", { name: "Done" }));
    const line = await says();
    expect(line.closest("article")).toBe(screen.getByText("Second").closest("article"));
    expect(within(screen.getByRole("region", { name: "To do" })).getByText("Second")).toBeTruthy();
  });
  it("the page of a task", async () => {
    render(<FinishTask task={two[0]} />);
    press("Done");
    await says();
  });
  it("a task deleted from its own page: said under the menu, gone with the next try", async () => {
    render(<TaskMenu id={1} />);
    const remove = async () => { press("Task actions"); fireEvent.click(await screen.findByRole("menuitem", { name: "Delete" })); };
    await remove();
    await says();
    save.mockImplementation(async () => undefined);
    await remove();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
  it("a row of the dashboard", async () => {
    render(<TickDone task={two[0]} />);
    press("Done: First");
    await says();
    await waitFor(() => expect((screen.getByRole("button", { name: "Done: First" }) as HTMLButtonElement).disabled).toBe(false));
  });
  it("a deleted opportunity is back on the board", async () => {
    const lead = { id: 1, status: "new", kind: "new", outcome: "open", moves: [], company: { id: 1, name: "Minta Kft." }, attempts: 0, createdAt: now.toISOString() } as unknown as Lead;
    render(<LeadsKanban columns={[{ kind: "new", label: "New", count: 1, value: 0, all: "/leads", about: [], order: false }]} leads={[lead]} stages={[]} scriptVariants={[]} />);
    press("More: Minta Kft.");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Delete the lead" }));
    press("Yes, delete");
    const line = await says();
    expect(line.closest("article")).toBe(screen.getByText("Minta Kft.").closest("article"));
  });
  it("stages: the order goes back, a delete says why under its row", async () => {
    const stage = (id: number, label: string) => ({ id, key: label, label, color: "#123456", position: id, isInitial: false, isTerminal: false, isCommitment: false, description: null });
    const { container, unmount } = render(<LeadStatusSetupClient statuses={[stage(1, "One"), stage(2, "Two")]} />);
    const order = () => [...container.querySelectorAll("summary")].map((x) => x.textContent);
    const slots = container.querySelectorAll("[draggable=true]");
    fireEvent.dragStart(slots[0]);
    fireEvent.dragOver(slots[1]);
    fireEvent.drop(slots[1]);
    await says();
    expect(order()).toEqual(["One", "Two"]);
    unmount();
    render(<LeadStatusSetupClient statuses={[stage(1, "One"), stage(2, "Two")]} />);
    press("Delete: Two");
    const line = await says();
    expect(line.parentElement).toBe(screen.getByRole("button", { name: "Delete: Two" }).parentElement!.parentElement);
  });
});
