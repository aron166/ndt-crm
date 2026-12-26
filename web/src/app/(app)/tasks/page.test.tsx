import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ loadTasks: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/tasks", useSearchParams: () => new URLSearchParams("due=late") }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/app/actions/tasks", () => ({ completeTask: vi.fn(async () => ({})), createTask: vi.fn(), updateTask: vi.fn(), reopenTask: vi.fn(), deleteTask: vi.fn(), moveTask: vi.fn() }));
vi.mock("./load", () => ({ loadTasks: m.loadTasks, newestDone: vi.fn(async () => []), PAGE_SIZE: 50 }));
import type { TaskRow } from "./task-row";
import TasksPage from "./page";

const task = (id: number, title: string): TaskRow => ({
  id, title, status: "created", type: "internal", category: null, dueDate: new Date("2026-01-12T09:00:00Z"), completedAt: null, estimatedMinutes: null, description: null, companyId: null, personId: null, leadId: null, parentTaskId: null,
  company: null, person: null, _count: { subTasks: 0 },
});
const page = async (tasks: TaskRow[], due = "late") => {
  m.loadTasks.mockResolvedValue({ tasks, open: tasks, counts: { open: tasks.length, week: 0, done: 0, all: tasks.length, late: tasks.length }, columns: {}, groups: {}, owners: [], page: 1, total: tasks.length });
  return TasksPage({ searchParams: Promise.resolve({ status: undefined, due, view: undefined, owner: undefined, page: undefined }) });
};
beforeEach(() => vi.clearAllMocks());

it("the edit window stays when the last task of the view goes: somebody else did it, or the tick before it came back", async () => {
  const { rerender } = render(await page([task(1, "Send the plan")]));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  fireEvent.change(await screen.findByDisplayValue("Send the plan"), { target: { value: "Send the new plan" } });
  rerender(await page([]));
  expect(screen.getByDisplayValue("Send the new plan")).toBeTruthy();
  expect(screen.getByText(/No tasks here\./)).toBeTruthy();
});

it("nothing to do at all is said in one line, without a list", async () => {
  render(await page([], ""));
  expect(screen.getByText("Nothing to do. New task adds one.")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
