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

const sent = (n: number) => { const f = Object.fromEntries(updateDeal.mock.calls[n][1]); delete f.pipelineId; return f; };

it("the window shows the clicked deal's own stage and contact, and a save without a change sends nothing, also for the second deal opened", async () => {
  const { rerender } = render(<DealModal {...props} open={false} />);
  for (const [n, d] of [deal(5, 3, 8), deal(6, 2, 9)].entries()) {
    rerender(<DealModal {...props} open initial={d} />);
    const form = (await screen.findByDisplayValue(d.title)).closest("form")!;
    for (const shown of [d.companyName, d.personName]) expect(form.textContent).toContain(shown);
    expect(form.querySelector("[role=combobox]")!.textContent).toContain(String(d.stageId));
    fireEvent.submit(form);
    await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(n + 1));
    expect(updateDeal.mock.calls[n][0]).toBe(d.id);
    expect(sent(n)).toEqual({});
    rerender(<DealModal {...props} open={false} />);
    await waitFor(() => expect(screen.queryByDisplayValue(d.title)).toBeNull());
  }
});

it("only what was changed in the window is sent; a removed contact is sent as empty", async () => {
  render(<DealModal {...props} open initial={{ ...deal(5, 3, 8), value: "100" }} />);
  fireEvent.change(await screen.findByDisplayValue("Munka 5"), { target: { value: "Más cím" } });
  fireEvent.change(screen.getByDisplayValue("100"), { target: { value: "" } });
  fireEvent.click(screen.getAllByRole("button", { name: "Törlés" })[1]);
  fireEvent.submit(screen.getByDisplayValue("Más cím").closest("form")!);
  await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
  expect(sent(0)).toEqual({ title: "Más cím", value: "", personId: "" });
});

const field = (key: string, type: string, options: string[] | null = null) => ({ id: key.length, key, label: key, type, required: false, options });

it("the pipeline's own fields: untouched ones are not sent, also when the saved value does not fit the field's type", async () => {
  const customFields = [field("note", "text"), field("size", "number"), field("day", "date"), field("moments", "multi_select", ["a", "b", "c"])];
  render(<DealModal {...props} pipeline={{ ...pipeline, customFields }} open
    initial={{ ...deal(5, 3, 8), customFieldValues: { note: "régi", size: "kb. 20", day: "jövő hét", moments: "b,a" } }} />);
  fireEvent.change(await screen.findByDisplayValue("régi"), { target: { value: "új" } });
  fireEvent.submit(screen.getByDisplayValue("új").closest("form")!);
  await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
  expect(sent(0)).toEqual({ cf_note: "új" });
});

it("an emptied field and a choice with every box unticked are sent as empty", async () => {
  const customFields = [field("note", "text"), field("moments", "multi_select", ["a", "b"])];
  render(<DealModal {...props} pipeline={{ ...pipeline, customFields }} open
    initial={{ ...deal(5, 3, 8), customFieldValues: { note: "régi", moments: "a,b" } }} />);
  fireEvent.change(await screen.findByDisplayValue("régi"), { target: { value: "" } });
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
  fireEvent.submit(screen.getByDisplayValue("Munka 5").closest("form")!);
  await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
  expect(sent(0)).toEqual({ cf_note: "", "cf_moments[]": "" });
});

const later = () => { let done!: (r: object) => void; const p = new Promise<object>((r) => { done = r; }); return { p, done }; };

it("Esc while a save runs does not close the window, so a refusal is still read", async () => {
  const onClose = vi.fn(), save = later();
  updateDeal.mockReturnValueOnce(save.p);
  render(<DealModal {...props} onClose={onClose} open initial={deal(5, 3, 8)} />);
  const title = await screen.findByDisplayValue("Munka 5");
  fireEvent.submit(title.closest("form")!);
  await screen.findByText("Mentés...");
  fireEvent.keyDown(title, { key: "Escape" });
  expect(onClose).not.toHaveBeenCalled();
  save.done({ error: "Személy nem található" });
  expect(await screen.findByText("Személy nem található")).toBeTruthy();
  await waitFor(() => expect(screen.queryByText("Mentés...")).toBeNull());
  fireEvent.keyDown(title, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("a refresh with the window open does not swap a field under the typed or saved value", async () => {
  const text = { ...pipeline, customFields: [field("size", "text")] };
  const initial = { ...deal(5, 3, 8), customFieldValues: { size: "kb. 20" } };
  const { rerender } = render(<DealModal {...props} pipeline={text} open initial={initial} />);
  await screen.findByDisplayValue("kb. 20");
  rerender(<DealModal {...props} pipeline={{ ...pipeline, customFields: [field("size", "number")] }} open initial={initial} />);
  fireEvent.submit(screen.getByDisplayValue("kb. 20").closest("form")!);
  await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
  expect(sent(0)).toEqual({});
});

it("a required multiple choice cannot be saved with every box unticked", async () => {
  const customFields = [{ ...field("moments", "multi_select", ["a", "b"]), label: "Alkalmak", required: true }];
  render(<DealModal {...props} pipeline={{ ...pipeline, customFields }} open initial={{ ...deal(5, 3, 8), customFieldValues: { moments: "a" } }} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "a" }));
  fireEvent.submit(screen.getByDisplayValue("Munka 5").closest("form")!);
  expect(await screen.findByText(/Alkalmak: /)).toBeTruthy();
  expect(updateDeal).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: "b" }));
  fireEvent.submit(screen.getByDisplayValue("Munka 5").closest("form")!);
  await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
});

it("another company with the old contact still on the deal: asks first, and a no goes back to the window", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => [{ id: 99, label: "Új Kft." }] })));
  const ask = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    render(<DealModal {...props} open initial={deal(5, 3, 8)} />);
    await screen.findByDisplayValue("Munka 5");
    fireEvent.click(screen.getAllByRole("button", { name: "Törlés" })[0]);
    fireEvent.change(screen.getAllByPlaceholderText("Keresés...")[0], { target: { value: "Új" } });
    fireEvent.click(await screen.findByRole("button", { name: "Új Kft." }));
    const form = screen.getByDisplayValue("Munka 5").closest("form")!;
    fireEvent.submit(form);
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("Teszt 8"));
    expect(updateDeal).not.toHaveBeenCalled();
    fireEvent.submit(form);
    await waitFor(() => expect(updateDeal).toHaveBeenCalledTimes(1));
    expect(sent(0)).toEqual({ companyId: "99" });
  } finally { ask.mockRestore(); vi.unstubAllGlobals(); }
});
