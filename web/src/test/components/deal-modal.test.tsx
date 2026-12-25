import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const updateDeal = vi.hoisted(() => vi.fn<(id: number, data: FormData) => Promise<object>>(async () => ({ success: true })));
vi.mock("@/app/actions/deals", () => ({ updateDeal, createDeal: vi.fn(async () => ({ success: true })) }));
import { DealModal } from "@/app/(app)/deals/DealModal";

// The board keeps the window mounted, closed and without a deal, and opens it with the deal that was clicked.
const stage = (id: number, name: string) => ({ id, name, color: "#000000", isTerminalWon: false, isTerminalLost: false });
const pipeline = { id: 9, stages: [stage(1, "Új"), stage(2, "Ajánlat"), stage(3, "Döntés")], customFields: [] };
const deal = (id: number, stageId: number, person: number) =>
  ({ id, title: `Munka ${id}`, stageId, companyId: 70 + id, companyName: `Minta ${id} Kft.`, personId: person, personName: `Teszt ${person}` });
const props = { onClose: () => {}, pipeline };

beforeEach(() => updateDeal.mockClear());

it("saving a deal without touching stage or contact keeps both, also for the second deal opened", async () => {
  const { rerender } = render(<DealModal {...props} open={false} />);
  for (const [n, d] of [deal(5, 3, 8), deal(6, 2, 9)].entries()) {
    rerender(<DealModal {...props} open initial={d} />);
    fireEvent.submit((await screen.findByDisplayValue(d.title)).closest("form")!);
    await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(n + 1));
    const [id, data] = updateDeal.mock.calls[n];
    expect({ id, stageId: data.get("stageId"), personId: data.get("personId"), companyId: data.get("companyId") })
      .toEqual({ id: d.id, stageId: String(d.stageId), personId: String(d.personId), companyId: String(d.companyId) });
    rerender(<DealModal {...props} open={false} />);
    await waitFor(() => expect(screen.queryByDisplayValue(d.title)).toBeNull());
  }
});
