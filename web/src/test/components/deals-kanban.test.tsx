import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const updateDeal = vi.hoisted(() => vi.fn<(id: number, data: FormData) => Promise<object>>(async () => ({ success: true })));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/app/actions/deals", () => ({ updateDeal, createDeal: vi.fn(), moveDeal: vi.fn(), deleteDeal: vi.fn() }));
import { DealsKanban } from "@/app/(app)/deals/DealsKanban";

const stage = (id: number, name: string) =>
  ({ id, name, color: "#000000", probability: 50, position: id, isTerminalWon: false, isTerminalLost: false });
const pipeline = { id: 9, name: "Minta", stages: [stage(1, "Új"), stage(2, "Ajánlat")], customFields: [] };
const deal = (over: object) => ({
  id: 5, title: "Régi cím", value: "100", currency: "HUF", stageId: 1, position: 0, expectedCloseDate: null, customFields: null,
  company: { id: 70, name: "Minta Kft." }, person: { id: 8, firstName: "Elek", lastName: "Teszt" }, stage: null, tasks: [], pipelineId: 9, ...over,
});

beforeEach(() => updateDeal.mockClear());

it("after a save the board and the window show the saved deal, without a reload of the page", async () => {
  const { rerender } = render(<DealsKanban pipeline={pipeline} deals={[deal({})]} />);
  fireEvent.click(screen.getByText("Régi cím"));
  fireEvent.change(await screen.findByDisplayValue("Régi cím"), { target: { value: "Új cím" } });
  fireEvent.submit(screen.getByDisplayValue("Új cím").closest("form")!);
  await waitFor(() => expect(refresh).toHaveBeenCalled());

  // What the refresh brings: the saved title, and a contact and value changed elsewhere meanwhile.
  rerender(<DealsKanban pipeline={pipeline} deals={[deal({ title: "Új cím", value: "250", person: { id: 9, firstName: "Anna", lastName: "Próba" } })]} />);
  expect(screen.queryByText("Régi cím")).toBeNull();
  fireEvent.click(screen.getByText("Új cím"));
  const form = (await screen.findByDisplayValue("Új cím")).closest("form")!;
  expect(screen.getByDisplayValue("250")).toBeTruthy();
  expect(form.textContent).toContain("Próba Anna");
});
