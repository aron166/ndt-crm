import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No connection, as on a building site: the save never arrives. The form says so and keeps everything that was typed.
const gone = vi.hoisted(() => vi.fn(async (): Promise<unknown> => { throw new TypeError("Failed to fetch"); }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/leads/1", useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/app/actions/offers", () => ({ createLeadOfferAction: gone }));
vi.mock("@/app/actions/callbacks", () => ({ scheduleLeadCallback: gone }));
vi.mock("@/app/actions/work", () => ({ signOffWorkAction: gone }));
vi.mock("@/app/actions/tags", () => ({ addTag: gone, removeTag: gone }));
vi.mock("@/app/actions/contacts", () => ({ addContact: gone, createPersonAndLink: gone }));
vi.mock("@/app/actions/company-attributes", () => ({ setPrimaryCompanyAttribute: gone, addSecondaryCompanyAttribute: gone, endCompanyAttribute: gone }));
vi.mock("@/app/actions/next-steps", () => ({ saveNextStepAction: gone }));
vi.mock("@/components/useTaskCompletion", () => ({ useTaskCompletion: () => ({ complete: gone, logModal: null }) }));
vi.mock("@/app/actions/leads", async (orig) => Object.fromEntries(Object.keys(await orig<object>()).map((k) => [k, gone])));

import { AddContactModal } from "@/app/(app)/companies/[id]/AddContactModal";
import { CompanyMetadataTab } from "@/app/(app)/companies/[id]/CompanyMetadataTab";
import { LeadEditModal } from "@/app/(app)/leads/[id]/LeadEditModal";
import { OfferForm } from "@/app/(app)/leads/[id]/OfferForm";
import { PauseDialog } from "@/app/(app)/leads/[id]/PauseDialog";
import { ScheduleCallDialog } from "@/app/(app)/leads/[id]/ScheduleCallDialog";
import { SignOffForm } from "@/app/(app)/work/[id]/signoff/SignOffForm";
import { NextStep } from "@/components/next-step/NextStep";
import { TagInput } from "@/components/tags/TagInput";

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const holds = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label).value;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const says = async (text: string | RegExp = "Could not save. Try again.") => { const line = await screen.findByRole("alert"); expect(line.textContent).toMatch(text); };

beforeEach(() => { gone.mockClear(); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("a save that does not arrive", () => {
  it("an offer", async () => {
    const onDone = vi.fn();
    render(<OfferForm leadId={1} offerType="service" onDone={onDone} onCancel={() => {}} />);
    type(/Net price/, "480000");
    press("Create the offer");
    await says();
    expect(holds(/Net price/)).toBe("480,000");
    expect(onDone).not.toHaveBeenCalled();
    await waitFor(() => expect((screen.getByRole("button", { name: "Create the offer" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("a call to schedule", async () => {
    const close = vi.fn();
    render(<ScheduleCallDialog leadId={1} open onOpenChange={close} onSaved={() => {}} />);
    type(/^Day/, "2027-01-12"); type(/^Note/, "Ask for Anna");
    press("Save");
    await says();
    expect(holds(/^Note/)).toBe("Ask for Anna");
    expect(close).not.toHaveBeenCalled();
  });

  it("a pause", async () => {
    const saved = vi.fn();
    render(<PauseDialog leadId={1} onClose={() => {}} onSaved={saved} />);
    type(/^Until/, "2027-02-01"); type(/^Note/, "After the winter");
    fireEvent.change(screen.getByLabelText(/^Why it waits/), { target: { value: screen.getByLabelText<HTMLSelectElement>(/^Why it waits/).options[1].value } });
    press("Pause");
    await says();
    expect(holds(/^Note/)).toBe("After the winter");
    expect(saved).not.toHaveBeenCalled();
  });

  it("the details of an opportunity", async () => {
    const close = vi.fn();
    render(<LeadEditModal open onClose={close} initial={{ id: 1, subject: "Slab" }} />);
    type("Subject", "Slab, 120 m2");
    press("Save");
    await says();
    expect(holds("Subject")).toBe("Slab, 120 m2");
    expect(close).not.toHaveBeenCalled();
  });

  it("a new person of a company", async () => {
    const close = vi.fn();
    render(<AddContactModal open onClose={close} companyId={3} />);
    press("New person");
    type("Last name", "Minta");
    press("Add");
    await says();
    expect(holds("Last name")).toBe("Minta");
    expect(close).not.toHaveBeenCalled();
  });

  it("a group of a company", async () => {
    render(<CompanyMetadataTab company={{ id: 3 } as never} attributes={[]} />);
    press(/^Set: TE/);
    type(/^TE/, "2511");
    press("Save");
    await says();
    expect(holds(/^TE/)).toBe("2511");
  });

  it("a step ticked off", async () => {
    render(<NextStep of={{ companyId: 3 }} name="Minta" users={[]} me={1} steps={[{ id: 5, title: "Ask again", type: "call", due: null, ownerId: 1, owner: "Anna", companyId: 3, personId: null }]} />);
    press("Done");
    await says();
    expect(screen.queryByText("Done. What comes next?")).toBeNull();
  });

  it("a tag: the word goes back into the field, a removed one comes back", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    render(<TagInput taggableType="company" taggableId={3} initialTags={[{ id: 1, name: "VIP", color: "#123456" }]} />);
    type("Add a tag", "Bridge");
    fireEvent.keyDown(screen.getByLabelText("Add a tag"), { key: "Enter" });
    await says();
    expect(holds("Add a tag")).toBe("Bridge");
    expect(screen.queryByText("Bridge")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /VIP/ }));
    await waitFor(() => expect(gone).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("VIP")).toBeTruthy());
  });
});

describe("the sign-off sheet without a connection", () => {
  const ink = { setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn() };
  let resized: () => void;
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { constructor(tell: () => void) { resized = tell; } observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ink as never);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,AAAA");
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(343);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(220);
    HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  });

  it("keeps the name, the work and the signature, and can be sent again as it is", async () => {
    render(<SignOffForm workId={7} leadId={1} />);
    type("Aláíró neve", "Minta Anna"); type("Elvégzett munka", "Födém vizsgálat");
    const pad = screen.getByLabelText("Aláírás");
    fireEvent.pointerDown(pad, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(pad, { clientX: 90, clientY: 40 });
    fireEvent.pointerUp(pad);
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Aláírás és teljesítésigazolás" });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await says("Nem sikerült menteni");
    act(() => resized()); // the line of the error moved the page, the pad has the size it had
    expect(holds("Aláíró neve")).toBe("Minta Anna");
    expect(holds("Elvégzett munka")).toBe("Födém vizsgálat");
    await waitFor(() => expect(send.disabled).toBe(false));
    expect(within(document.body).queryByText(/elfordult/)).toBeNull();
    fireEvent.click(send);
    await waitFor(() => expect(gone).toHaveBeenCalledTimes(2));
    expect(gone.mock.calls[1]).toEqual(gone.mock.calls[0]);
  });
});
