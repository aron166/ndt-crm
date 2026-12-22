import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({ moveLead: vi.fn(), logLeadCall: vi.fn(), createLeadOfferAction: vi.fn() }));
const query = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/leads/1", useSearchParams: () => new URLSearchParams(query.value),
}));
vi.mock("@/app/actions/leads", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/app/actions/offers", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/lib/db", () => ({ db: {} }));

import { LeadDetailClient } from "./LeadDetailClient";
import { CallMode } from "./v2/CallMode";
import { OfferForm } from "./OfferForm";

const none = { offers: 0, out: null, draft: null, visitId: null, demoId: null, signed: false, invoiced: false, onSite: true };
const page = (status: string, deal: object) => {
  const props = {
    lead: {
      id: 1, status, message: null, lostReason: null, outcome: "open", assignedToId: 1, estimatedValue: null, receivedDate: null, createdAt: "2026-12-01T08:00:00Z",
      convertedDealId: null, customFields: null, offerType: "service", intent: null, companyId: 1, campaign: null, source: null, sourceApp: null, subject: null,
      serviceInterest: null, tier: null, nextAction: null, nextDue: null, attempts: 0, company: { id: 1, name: "Minta Kft.", city: null, website: null },
      contact: { id: 1, role: null, email: "anna@example.test", phone: "+36300000001", person: null },
    },
    firstContactMin: null, interactions: [], auditEntries: [], statusHistory: [], datedTasks: [], offers: [], documents: [],
    statuses: [{ key: "ordered", label: "Megrendelt" }, { key: "won", label: "Nyert" }], users: [], openTasks: [], questions: [], qualification: {}, answerSources: {}, questionSets: [],
    scriptVariants: [], callTypeCounts: [], offersPanel: null, keyFacts: [], leadOpen: true, deal: { ...none, ...deal },
  } as unknown as React.ComponentProps<typeof LeadDetailClient>;
  return render(<LeadDetailClient {...props} />);
};

beforeEach(() => { vi.clearAllMocks(); query.value = ""; act.moveLead.mockResolvedValue({ success: true }); act.logLeadCall.mockResolvedValue({ success: true, bookingConflicts: [] }); });

describe("the lead page", () => {
  it("'Kifizette, lezárás' asks first and says it cannot be undone", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    page("ordered", { invoiced: true });
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("nem lehet visszavonni"));
    expect(act.moveLead).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    await waitFor(() => expect(act.moveLead).toHaveBeenCalledWith(1, "won", { event: "order_won" }));
  });

  it("a move that was saved with a problem says so", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    act.moveLead.mockResolvedValue({ success: true, warning: "Mentve, de a megrendelő nem készült el" });
    page("ordered", { invoiced: true });
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    expect(await screen.findByText(/a megrendelő nem készült el/)).toBeTruthy();
  });
});

describe("a call", () => {
  const call = (stage: string, accepts: string | boolean) => {
    const onAnswer = vi.fn();
    const { container } = render(<CallMode stage={stage} accepts={accepts} note="" pending={false} onNote={() => {}} onAnswer={onAnswer} onCancel={() => {}} />);
    return { onAnswer, ui: within(container) };
  };
  it("sends the reason that was tapped as a code", () => {
    const { onAnswer, ui } = call("contacting", false);
    fireEvent.click(ui.getByRole("button", { name: "Nem kéri" }));
    fireEvent.click(ui.getByRole("button", { name: "Drága" }));
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "not_interested", lostCode: "price" }));
  });
  it("'Elfogadta' names the offer, and is missing while none went out", () => {
    expect(call("offer_sent", "AJ-1, nettó 480 000 Ft").ui.getByRole("button", { name: /Elfogadta/ }).textContent).toContain("AJ-1");
    expect(call("offer_sent", false).ui.queryByRole("button", { name: /Elfogadta/ })).toBeNull();
  });
});

describe("the offer form", () => {
  it("a rental needs its months, and says the price is for the whole period", () => {
    const { container } = render(<OfferForm leadId={1} offerType="rental" onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    const price = ui.getByLabelText(/teljes időszakra/);
    const make = ui.getByRole("button", { name: "Ajánlat elkészítése" }) as HTMLButtonElement;
    fireEvent.change(price, { target: { value: "900000" } });
    expect(make.disabled).toBe(true);
    fireEvent.change(ui.getByLabelText(/hónap/i), { target: { value: "3" } });
    expect(make.disabled).toBe(false);
  });
});
