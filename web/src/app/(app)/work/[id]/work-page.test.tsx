import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const step = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/actions/work", () => ({ workStepAction: step }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@astryxdesign/core/Toast", () => ({ useToast: () => () => () => {} }));
vi.mock("./AddPaper", () => ({ AddPaper: () => null }));
vi.mock("../../leads/[id]/v2/BookingDrawer", () => ({ BookingDrawer: () => null }));
import type { WorkFacts } from "@/lib/work/work";
import { WorkDetail } from "./WorkDetail";
import type { WorkView } from "./work-types";

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 9));
const event = (id: number, name: string, note: string | null, day: number) => ({ id, event: name, note, at: at(day), by: "Péter" });
const show = (facts: Partial<WorkFacts> = {}, work: Partial<WorkView> = {}) => render(
  <WorkDetail
    users={[{ id: 1, name: "Péter" }]} paymentDays={8}
    facts={{ kind: "service", net: 480_000, nextDue: at(20), startedAt: null, doneAt: at(11), cancelledAt: null, invoicedAt: at(12), paymentDue: at(20), paidAt: null, visitAt: null, ...facts }}
    work={{
      id: 7, title: "Survey", leadId: 3, leadTitle: null, leadOpen: false, company: { id: 5, name: "Minta Kft.", city: "Győr" }, person: { id: 6, firstName: "Anna", lastName: "Minta" },
      ownerId: 1, phone: "+36 30 000 0001", email: null, acceptedAt: at(10), acceptedVia: "email", acceptedNote: "Rendben, kérjük.", acceptedBy: "Péter", invoiceNumber: "E-53", cancelReason: null,
      quote: { id: 9, quoteNumber: "AJ-21" }, documents: [], papers: [], visits: [], site: null,
      events: [event(3, "invoiced", "E-53", 12), event(2, "done", null, 11), event(1, "accepted", "Rendben, kérjük.", 10)], ...work,
    }}
  />,
);
const bar = () => within(screen.getByRole("group", { name: "Actions" }));
beforeEach(() => { step.mockReset().mockResolvedValue({ success: true }); });

describe("the page of a job", () => {
  it("on the phone bar the call comes first and wide, the step of the job second", () => {
    show();
    expect([...screen.getByRole("group", { name: "Actions" }).children].map((x) => x.textContent)).toEqual(["Call +36 30 000 0001", "Mark paid"]);
    expect(bar().getByRole("link").className).toContain("primary");
    expect(bar().getByRole("button").className).not.toContain("primary");
  });

  it("without a number the step is the wide one", () => {
    show({}, { phone: null });
    expect(bar().getByRole("button", { name: "Mark paid" }).className).toContain("primary");
  });

  it("'Mark paid' names the sum and the customer, and saves only when that is confirmed", async () => {
    show();
    fireEvent.click(bar().getByRole("button", { name: "Mark paid" }));
    expect(step).not.toHaveBeenCalled();
    const form = within(screen.getByRole("group", { name: "Mark paid" }));
    expect(form.getByText(/480,000 Ft/).textContent).toMatch(/net.*Minta Kft\./);
    fireEvent.click(form.getByRole("button", { name: "Mark paid" }));
    await waitFor(() => expect(step).toHaveBeenCalledWith(7, { do: "paid" }));
  });

  it("says each fact once: the invoice number, the yes in their words, the number", () => {
    show({ paidAt: at(18), nextDue: null }, { events: [event(4, "paid", null, 18), event(3, "invoiced", "E-53", 12), event(2, "done", null, 11), event(1, "accepted", "Rendben, kérjük.", 10)] });
    expect(screen.getAllByText(/E-53/)).toHaveLength(1);
    expect(screen.getAllByText("Rendben, kérjük.")).toHaveLength(1);
    expect(screen.queryByText("+36 30 000 0001", { selector: "dd *" })).toBeNull();
    for (const word of ["Invoiced", "Invoice", "Paid", "Done"]) expect(screen.queryByText(word, { selector: "dt" })).toBeNull();
  });

  it("a job that came over without a history keeps its dates under Details", () => {
    show({}, { events: [event(1, "carried_over", null, 10)] });
    for (const word of ["Accepted", "Done", "Invoiced", "Invoice"]) expect(screen.getByText(word, { selector: "dt" })).toBeTruthy();
  });

  it("a bill that went out before the work is done is told in the band while the work is what comes next", () => {
    show({ doneAt: null, visitAt: new Date(Date.now() + 5 * 86_400_000), paymentDue: new Date(Date.now() + 9 * 86_400_000) }, { events: [event(3, "invoiced", "E-53", 12)] });
    expect(screen.getByText(/^To collect, due /)).toBeTruthy();
  });
});
