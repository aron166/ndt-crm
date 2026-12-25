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

const sent = (n: number) => Object.fromEntries(updateTask.mock.calls[n][1]);

// The task list keeps the window mounted, closed and without a task, and opens it with the task that was clicked.
it("a save without a change sends nothing, also for the second task opened", async () => {
  const tasks = [
    { id: 5, title: "Hívd vissza", type: "call", status: "in_progress", costCode: null, costQuantity: null, costUnit: null, costUnitRate: null, shows: [/call|Hívás/, /in_progress|Folyamatban/] },
    { id: 6, title: "Helyszíni mérés", type: "field_visit", status: "done", costCode: "KID", costQuantity: 80, costUnit: "m²", costUnitRate: 300, shows: [/field_visit|Helyszíni munka/, /done|Elvégezve/] },
  ];
  const { rerender } = render(<TaskModal open={false} onClose={() => {}} />);
  for (const [n, t] of tasks.entries()) {
    rerender(<TaskModal open onClose={() => {}} initial={t} />);
    const form = (await screen.findByDisplayValue(t.title)).closest("form")!;
    const selects = form.querySelectorAll("[role=combobox]");
    t.shows.forEach((text, i) => expect(selects[i].textContent).toMatch(text));
    if (t.costQuantity) for (const v of ["80", "m²", "300"]) expect(screen.getByDisplayValue(v)).toBeTruthy();
    fireEvent.submit(form);
    await waitFor(() => expect(updateTask).toHaveBeenCalledTimes(n + 1));
    expect(updateTask.mock.calls[n][0]).toBe(t.id);
    expect(sent(n)).toEqual({});
    rerender(<TaskModal open={false} onClose={() => {}} />);
    await waitFor(() => expect(screen.queryByDisplayValue(t.title)).toBeNull());
  }
});

it.each([
  ["the task list", (t: ListTask) => <TasksClient tasks={[t]} />],
  ["the tasks of a company or person", (t: ListTask) => <ContextTasksTab tasks={[t]} companyId={70} companyName="Minta Kft." />],
])("from %s only what was changed is sent, an emptied field as empty", async (_, view) => {
  render(view({
    id: 5, title: "Hívd vissza", type: "call", category: "revenue_generating", status: "created", dueDate: new Date("2027-01-12T13:30:00Z"), estimatedMinutes: 30,
    description: "régi", companyId: 70, personId: null, leadId: null, parentTaskId: null, company: { id: 70, name: "Minta Kft." }, person: null,
    costCode: "KID", costQuantity: 80, costUnit: "km", costUnitRate: 300, _count: { subTasks: 0 },
  }));
  fireEvent.click(screen.getByRole("button", { name: "Szerkesztés" }));
  fireEvent.change(await screen.findByDisplayValue("régi"), { target: { value: "" } });
  fireEvent.change(screen.getByDisplayValue("80"), { target: { value: "90" } });
  fireEvent.submit(screen.getByDisplayValue("Hívd vissza").closest("form")!);
  await waitFor(() => expect(updateTask).toHaveBeenCalledTimes(1));
  expect(sent(0)).toEqual({ description: "", costQuantity: "90" });
});

it("Esc while a save runs does not close the window, so a refusal is still read", async () => {
  const onClose = vi.fn();
  let done!: (r: object) => void;
  updateTask.mockReturnValueOnce(new Promise((r) => { done = r; }));
  render(<TaskModal open onClose={onClose} initial={{ id: 5, title: "Hívd vissza" }} />);
  const title = await screen.findByDisplayValue("Hívd vissza");
  fireEvent.submit(title.closest("form")!);
  await screen.findByText("Mentés...");
  fireEvent.keyDown(title, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  done({ error: "Cég nem található" });
  expect(await screen.findByText("Cég nem található")).toBeTruthy();
});
