import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({ saveOwnValuesAction: vi.fn(async () => ({ success: true })), saveNextStepAction: vi.fn(), complete: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/next-steps", () => ({ saveNextStepAction: act.saveNextStepAction }));
vi.mock("@/components/useTaskCompletion", () => ({ useTaskCompletion: () => ({ complete: act.complete, logModal: null }) }));
vi.mock("@/app/actions/sales-setup", () => ({ saveOwnValuesAction: act.saveOwnValuesAction }));
vi.mock("@/lib/db", () => ({ db: {} }));

import { EditDetails, type DetailField } from "@/components/customer/EditDetails";
import { NextStep } from "@/components/next-step/NextStep";
import { OwnFields } from "@/components/own-fields/OwnFields";

beforeEach(() => { vi.clearAllMocks(); act.saveNextStepAction.mockResolvedValue({ success: true }); act.complete.mockResolvedValue(undefined); });

describe("the details of a customer", () => {
  const fields: DetailField<"name" | "city" | "email" | "status">[] = [
    { key: "name", label: "Name", required: true }, { key: "city", label: "Town" }, { key: "email", label: "Email", type: "email" },
    { key: "status", label: "Status", options: [{ value: "a", label: "Active" }] },
  ];
  const open = (values = { name: "Minta Kft.", city: "", email: "a@x.test", status: "a" }) => {
    const onSave = vi.fn(async () => undefined);
    render(<EditDetails fields={fields} values={values} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    return onSave;
  };

  it("sends only what was changed: a colleague may have filled in the rest since the page was opened", async () => {
    const onSave = open();
    fireEvent.change(screen.getByLabelText("Town"), { target: { value: " Győr " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ city: "Győr" }));
  });

  it("an old address that is not a real one never blocks the save, and a choice that cannot be emptied offers no empty one", async () => {
    open({ name: "Minta Kft.", city: "", email: "nem jó cím", status: "a" });
    expect(screen.getByLabelText<HTMLInputElement>("Email").validity.valid).toBe(true);
    expect(screen.queryByRole("option", { name: "Not set" })).toBeNull();
  });
});

describe("the fields a business added", () => {
  it.each(["date", "yes_no"] as const)("a value from when the field was of another kind (now %s) is not wiped by saving another field", async (kind) => {
    const f = (key: string, label: string, type: "date" | "yes_no" | "text") => ({ key, label, type, options: [], beforeOffer: false });
    render(<OwnFields on="company" id={3} fields={[f("site", "Site", kind), f("b", "Budget", "text")]} values={{ site: "Győr" }} />);
    fireEvent.click(screen.getByRole("button", { name: /Fill|Change/ }));
    fireEvent.change(screen.getByLabelText("Budget"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(act.saveOwnValuesAction).toHaveBeenCalledWith("company", 3, { b: "5" }));
  });
});

describe("changing a next step", () => {
  const users = [{ id: 1, name: "Anna" }, { id: 2, name: "Béla" }];
  const step = (o: object = {}) => ({ id: 5, title: "Visszahívás: Minta", type: "meeting", due: "2027-01-11T23:30:00.000Z", ownerId: 2, owner: "Béla", companyId: 3, personId: null, ...o });
  const show = (...steps: ReturnType<typeof step>[]) => render(<NextStep of={{ companyId: 3 }} name="Minta" steps={steps} users={users} me={1} />);

  it("shows the day in Budapest and sends only what was touched", async () => {
    show(step());
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByLabelText<HTMLInputElement>(/When/).value).toBe("2027-01-12");
    fireEvent.change(screen.getByLabelText(/Who/), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(act.saveNextStepAction).toHaveBeenCalledWith({ companyId: 3 }, { ownerId: 1 }, 5));
  });

  it("nothing touched saves nothing", async () => {
    show(step());
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Change" })).toBeTruthy());
    expect(act.saveNextStepAction).not.toHaveBeenCalled();
  });

  it("the ones after it can be read and ticked off here: Today leads to this page for each of them", async () => {
    show(step({ title: "First" }), step({ id: 6, title: "Second" }));
    expect(screen.getByText("Second")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done: Second" }));
    await waitFor(() => expect(act.complete).toHaveBeenCalledWith(expect.objectContaining({ id: 6 })));
    expect(screen.queryByText("Done. What comes next?")).toBeNull();
  });
});
