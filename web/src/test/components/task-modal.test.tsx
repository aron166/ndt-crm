import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const updateTask = vi.hoisted(() => vi.fn<(id: number, data: FormData) => Promise<object>>(async () => ({ success: true })));
vi.mock("@/app/actions/tasks", () => ({ updateTask, createTask: vi.fn(async () => ({ success: true })), reopenTask: vi.fn(), deleteTask: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/components/useTaskCompletion", () => ({ useTaskCompletion: () => ({ complete: vi.fn(), logModal: null }) }));
vi.mock("@/app/actions/cost-rates", () => ({ getCostRates: vi.fn(async () => []) }));
import type { ComponentProps } from "react";
import { TaskModal } from "@/app/(app)/tasks/TaskModal";
import { TasksClient } from "@/app/(app)/tasks/TasksClient";
import { ContextTasksTab } from "@/components/ContextTasksTab";

type ListTask = ComponentProps<typeof TasksClient>["tasks"][number];

beforeEach(() => updateTask.mockClear());

// The task list keeps the window mounted, closed and without a task, and opens it with the task that was clicked.
it("saving a task without touching its type, status or costs keeps them, also for the second task opened", async () => {
  const tasks = [
    { id: 5, title: "Hívd vissza", type: "call", status: "in_progress", costCode: null, costQuantity: null, costUnit: null, costUnitRate: null },
    { id: 6, title: "Helyszíni mérés", type: "field_visit", status: "done", costCode: "KID", costQuantity: 80, costUnit: "m²", costUnitRate: 300 },
  ];
  const { rerender } = render(<TaskModal open={false} onClose={() => {}} />);
  for (const [n, t] of tasks.entries()) {
    rerender(<TaskModal open onClose={() => {}} initial={t} />);
    fireEvent.submit((await screen.findByDisplayValue(t.title)).closest("form")!);
    await waitFor(() => expect(updateTask).toHaveBeenCalledTimes(n + 1));
    const [id, data] = updateTask.mock.calls[n];
    const sent = Object.fromEntries(["type", "status", "costCode", "costQuantity", "costUnit", "costUnitRate"].map((k) => [k, data.get(k)]));
    expect({ id, ...sent }).toEqual({
      id: t.id, type: t.type, status: t.status, costCode: t.costCode ?? "", costQuantity: String(t.costQuantity ?? ""), costUnit: t.costUnit ?? "", costUnitRate: String(t.costUnitRate ?? ""),
    });
    rerender(<TaskModal open={false} onClose={() => {}} />);
    await waitFor(() => expect(screen.queryByDisplayValue(t.title)).toBeNull());
  }
});

it.each([
  ["the task list", (t: ListTask) => <TasksClient tasks={[t]} />],
  ["the tasks of a company or person", (t: ListTask) => <ContextTasksTab tasks={[t]} companyId={70} companyName="Minta Kft." />],
])("a save from %s keeps what the window does not show: the task's category and its actual minutes", async (_, view) => {
  render(view({
    id: 5, title: "Hívd vissza", type: "call", category: "revenue_generating", status: "created", dueDate: null, estimatedMinutes: 30, actualMinutes: 25,
    description: null, companyId: 70, personId: null, leadId: null, parentTaskId: null, company: { id: 70, name: "Minta Kft." }, person: null,
    costCode: null, costQuantity: null, costUnit: null, costUnitRate: null, _count: { subTasks: 0 },
  }));
  fireEvent.click(screen.getByRole("button", { name: "Szerkesztés" }));
  fireEvent.submit((await screen.findByDisplayValue("Hívd vissza")).closest("form")!);
  await waitFor(() => expect(updateTask).toHaveBeenCalledTimes(1));
  const data = updateTask.mock.calls[0][1];
  expect([data.get("type"), data.get("category"), data.get("actualMinutes")]).toEqual(["call", "revenue_generating", "25"]);
});
