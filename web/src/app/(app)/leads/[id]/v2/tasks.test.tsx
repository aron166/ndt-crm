import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Tasks, type OpenTask } from "./Tasks";

beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-26T10:00:00Z") }); });
afterEach(() => vi.useRealTimers());

it("says an hour only when it was agreed, and only such a one is late on its own day", () => {
  const task = (id: number, title: string, dueDate: string | null, o: Partial<OpenTask> = {}): OpenTask => ({ id, title, dueDate, type: "call", assignedTo: null, ...o });
  render(<Tasks tasks={[
    task(1, "Rule", "2026-12-26T08:00:00.000Z", { setMembership: ["w2_lifecycle"] }), task(2, "Agreed", "2026-12-26T08:00:00.000Z", { setMembership: ["callback"] }),
    task(3, "Visit", "2026-12-24T08:00:00.000Z", { type: "meeting", startsAt: "2026-12-28T13:00:00.000Z" }), task(4, "Offer", "2026-12-28T13:00:00.000Z", { type: "internal" }), task(5, "Someday", null),
  ]} />);
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Ruletoday", "Agreedtoday 09:00, late", "Visit28 Dec 14:00", "Offer28 Dec", "Somedayno date"]);
});
