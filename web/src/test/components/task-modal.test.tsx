import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const updateTask = vi.hoisted(() => vi.fn<(id: number, data: FormData) => Promise<object>>(async () => ({ success: true })));
vi.mock("@/app/actions/tasks", () => ({ updateTask, createTask: vi.fn(async () => ({ success: true })) }));
vi.mock("@/app/actions/cost-rates", () => ({ getCostRates: vi.fn(async () => []) }));
import { TaskModal } from "@/app/(app)/tasks/TaskModal";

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
