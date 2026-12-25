import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({ moveLead: vi.fn(), logLeadCall: vi.fn(), createLeadOfferAction: vi.fn(), setLeadOutcomeAction: vi.fn(), getWinOffer: vi.fn() }));
const query = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/leads/1", useSearchParams: () => new URLSearchParams(query.value),
}));
vi.mock("@/app/actions/leads", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/app/actions/offers", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/lib/db", () => ({ db: {} }));

import { LeadMoveDialog } from "@/components/LeadMoveDialog";
import { CallOutcomeModal } from "../CallOutcomeModal";
import { LeadsKanban } from "../LeadsKanban";
import { LeadDetailClient } from "./LeadDetailClient";
import { CallMode } from "./v2/CallMode";
import { OfferForm } from "./OfferForm";

const none = { offers: 0, out: null, draft: null, visitBooked: false, visits: [], demos: [], signed: false, invoiced: false, onSite: true };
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

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => { vi.clearAllMocks(); query.value = ""; act.moveLead.mockResolvedValue({ success: true }); act.logLeadCall.mockResolvedValue({ success: true, bookingConflicts: [] }); act.setLeadOutcomeAction.mockResolvedValue({ success: true }); });

describe("the lead page", () => {
  it("'Kifizette, lezárás' asks first and says it cannot be undone", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    act.getWinOffer.mockResolvedValue({ stage: "ordered", out: null });
    page("ordered", { invoiced: true });
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.stringContaining("nem lehet visszavonni")));
    expect(act.setLeadOutcomeAction).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    await waitFor(() => expect(act.setLeadOutcomeAction).toHaveBeenCalledWith(1, "won", null, null));
  });

  it("'Demó megvolt' names the demo it closes and sends its id", async () => {
    page("demo_booked", { demos: [{ id: 44, at: Date.now() + 8 * 86_400_000 }, { id: 43, at: Date.now() - 86_400_000 }] });
    fireEvent.click(screen.getByRole("button", { name: /^Demó megvolt.*\d/ }));
    await waitFor(() => expect(act.moveLead).toHaveBeenCalledWith(1, "demo_done", { event: "demo_delivered", visitTaskId: 43 }));
  });

  it("a move that was saved with a problem says so", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    act.getWinOffer.mockResolvedValue({ stage: "ordered", out: null });
    act.setLeadOutcomeAction.mockResolvedValue({ success: true, warning: "Mentve, de a megrendelő nem készült el" });
    page("ordered", { invoiced: true });
    fireEvent.click(screen.getByRole("button", { name: "Kifizette, lezárás" }));
    expect(await screen.findByText(/a megrendelő nem készült el/)).toBeTruthy();
  });
});

describe("a call that could not be saved", () => {
  it("does not stay on the page as logged", async () => {
    query.value = "mode=call";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Nincs felelős" }, { status: 422 })));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "Nem vette fel" }));
    expect(screen.getByText("Rögzítve: Nem vette fel.")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(15_000);
    await waitFor(() => expect(screen.getByText("A hívás nem mentődött el: Nincs felelős")).toBeTruthy());
    expect(screen.queryByText("Rögzítve: Nem vette fel.")).toBeNull();
  });
});

describe("a one-tap call result", () => {
  it("is sent in a request that outlives the page when the tab closes right after the tap", async () => {
    query.value = "mode=call";
    const sent = vi.fn(async () => Response.json({ success: true }));
    vi.stubGlobal("fetch", sent);
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "Nem vette fel" }));
    expect(sent).not.toHaveBeenCalled(); // Undo is still possible
    window.dispatchEvent(new Event("pagehide"));
    expect(sent).toHaveBeenCalledExactlyOnceWith("/api/quick-call", expect.objectContaining({ method: "POST", keepalive: true }));
    const [, init] = sent.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ kind: "lead", leadId: 1, outcome: "no_answer", note: "Nem vette fel", tapId: expect.any(String) });
    expect(act.logLeadCall).not.toHaveBeenCalled();
  });

  it("tapped again after a lost answer it is the same call; the next call is a new one", async () => {
    query.value = "mode=call";
    let lost = true;
    const sent = vi.fn(async (_url: string, _init: RequestInit) => { if (lost) throw new TypeError("network"); return Response.json({ success: true }); });
    vi.stubGlobal("fetch", sent);
    page("contacting", {});
    const tap = async (n: number) => {
      const button = screen.queryByRole("button", { name: "Nem vette fel" });
      if (!button) fireEvent.click(screen.getAllByRole("button", { name: /Hívás/ })[0]);
      fireEvent.click(screen.getByRole("button", { name: "Nem vette fel" }));
      window.dispatchEvent(new Event("pagehide"));
      await waitFor(() => expect(sent).toHaveBeenCalledTimes(n));
      return JSON.parse(sent.mock.calls[n - 1][1].body as string).tapId as string;
    };
    const first = await tap(1);
    await waitFor(() => expect(screen.getByText(/A hívás nem mentődött el/)).toBeTruthy());
    lost = false;
    expect(await tap(2)).toBe(first);
    await new Promise((r) => setTimeout(r, 20));
    expect(await tap(3)).not.toBe(first);
  });

  it("a login page instead of an answer is not 'saved'", async () => {
    query.value = "mode=call";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })));
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "Nem vette fel" }));
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(screen.getByText(/A hívás nem mentődött el/)).toBeTruthy());
  });
});

describe("what ends or closes a lead asks first", () => {
  const OUT = { id: 7, number: "AJ-7", net: 480_000 };
  it("leaving an order says the job ends, from the dialog and after a call", () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<LeadMoveDialog leadId={1} from="ordered" target="contacting" targetLabel="Hívás alatt" onClose={() => {}} onMoved={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Áthelyezés" }));
    expect(ask).toHaveBeenLastCalledWith(expect.stringContaining("véget ér a megrendelt munka"));
    expect(act.moveLead).not.toHaveBeenCalled();
    query.value = "mode=call";
    ask.mockClear();
    page("ordered", { out: OUT });
    fireEvent.click(screen.getByRole("button", { name: "Rossz szám", hidden: true }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("véget ér a megrendelt munka"));
    expect(screen.queryByText("Rögzítve: Rossz szám.")).toBeNull();
  });

  it("'Nem nekünk való' after a call on an order asks too", () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    query.value = "mode=call";
    page("ordered", { out: OUT });
    fireEvent.click(screen.getByRole("button", { name: "Nem kéri" }));
    fireEvent.click(screen.getByRole("button", { name: /^Nem nekünk való/ }));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("véget ér a megrendelt munka"));
    expect(act.logLeadCall).not.toHaveBeenCalled();
  });

  it.each(["wrong_number", "not_interested", "disqualified"] as const)("the board's call window asks before %s ends an order", async (initialOutcome) => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const opened = (open: boolean) => <CallOutcomeModal open={open} onClose={() => {}} leadId={1} stage="ordered" initialOutcome={initialOutcome} initialNote="Hívás" />;
    const { rerender } = render(opened(false));
    rerender(opened(true));
    fireEvent.submit(document.querySelector("form")!);
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("véget ér a megrendelt munka"));
    expect(act.logLeadCall).not.toHaveBeenCalled();
  });

  it("'Nyert' on the lead page asks about the offer that is out now, not when the page loaded", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(true);
    const pick = () => fireEvent.change(screen.getByLabelText("Eredmény"), { target: { value: "won" } });
    act.getWinOffer.mockResolvedValue({ stage: "offer_sent", out: OUT });
    page("offer_sent", {});
    pick();
    await waitFor(() => expect(act.setLeadOutcomeAction).toHaveBeenCalledWith(1, "won", null, 7));
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("AJ-7"));
    act.getWinOffer.mockResolvedValue({ stage: "contacting", out: null });
    pick();
    await waitFor(() => expect(act.setLeadOutcomeAction).toHaveBeenLastCalledWith(1, "won", null, null));
  });

  it("'Elfogadta' says when the page showed no offer, from the button and after a call", async () => {
    page("offer_sent", {});
    fireEvent.click(screen.getByRole("button", { name: "Elfogadta" }));
    await waitFor(() => expect(act.moveLead).toHaveBeenCalledWith(1, "ordered", { event: "offer_accepted", acceptQuoteId: null }));
    cleanup();
    query.value = "mode=call";
    page("offer_sent", {});
    fireEvent.click(screen.getByRole("button", { name: "Elfogadta" }));
    await waitFor(() => expect(act.logLeadCall).toHaveBeenCalledWith(1, expect.objectContaining({ outcome: "offer_accepted", acceptQuoteId: null })));
  });

  it("'Nyert' on the board names the offer, and closes nothing on cancel", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    act.getWinOffer.mockResolvedValue({ stage: "offer_sent", out: OUT });
    act.setLeadOutcomeAction.mockResolvedValue({ success: true });
    const board = {
      statuses: [{ key: "offer_sent", label: "Ajánlat kiküldve" }], columnTotals: {}, columnLimit: 50, scriptVariants: [],
      leads: [{ id: 1, status: "offer_sent", outcome: "open", company: { id: 1, name: "Minta Kft." }, contact: null, createdAt: "2026-12-01T08:00:00Z", attempts: 0, tasks: [] }],
    } as unknown as React.ComponentProps<typeof LeadsKanban>;
    render(<LeadsKanban {...board} />);
    const pick = () => fireEvent.change(screen.getByLabelText("Kimenetel"), { target: { value: "won" } });
    pick();
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.stringContaining("AJ-7")));
    expect(act.setLeadOutcomeAction).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    pick();
    await waitFor(() => expect(act.setLeadOutcomeAction).toHaveBeenCalledWith(1, "won", null, 7));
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
  it("shows the company that has this name already, and makes nothing until one is picked", async () => {
    act.createLeadOfferAction.mockResolvedValueOnce({ matches: [{ id: 31, name: "Minta Kft.", city: "Győr" }] }).mockResolvedValue({ success: true });
    const onDone = vi.fn();
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={onDone} onCancel={() => {}} />);
    const ui = within(container);
    fireEvent.change(ui.getByLabelText(/Nettó ár/), { target: { value: "480000" } });
    fireEvent.change(ui.getByLabelText(/Cég neve/), { target: { value: "minta kft." } });
    fireEvent.click(ui.getByRole("button", { name: "Ajánlat elkészítése" }));
    const old = await ui.findByRole("button", { name: /Minta Kft\., Győr/ });
    expect(onDone).not.toHaveBeenCalled();
    const fresh = ui.getByRole("button", { name: /új cég/ }) as HTMLButtonElement;
    await waitFor(() => expect(fresh.disabled).toBe(false)); // shown a moment before the save is over, and locked until then
    fireEvent.click(fresh);
    await waitFor(() => expect(act.createLeadOfferAction).toHaveBeenLastCalledWith(1, expect.objectContaining({ companyName: "minta kft.", newCompany: true })));
    await waitFor(() => expect((old as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(old);
    await waitFor(() => expect(act.createLeadOfferAction).toHaveBeenLastCalledWith(1, expect.objectContaining({ companyId: 31 })));
    fireEvent.change(ui.getByLabelText(/Cég neve/), { target: { value: "Másik Kft." } });
    expect(ui.queryByRole("button", { name: /új cég/ })).toBeNull();
  });
  it("the company buttons wait for a full form, like the submit button", async () => {
    act.createLeadOfferAction.mockResolvedValue({ matches: [{ id: 31, name: "Minta Kft.", city: "Győr" }] });
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    fireEvent.change(ui.getByLabelText(/Nettó ár/), { target: { value: "480000" } });
    fireEvent.change(ui.getByLabelText(/Cég neve/), { target: { value: "Minta Kft." } });
    fireEvent.click(ui.getByRole("button", { name: "Ajánlat elkészítése" }));
    const picks = [await ui.findByRole("button", { name: /Győr/ }), ui.getByRole("button", { name: /új cég/ })] as HTMLButtonElement[];
    await waitFor(() => expect(picks.map((b) => b.disabled)).toEqual([false, false]));
    fireEvent.change(ui.getByLabelText(/Nettó ár/), { target: { value: "" } });
    expect(picks.map((b) => b.disabled)).toEqual([true, true]);
  });
  it("asks for the company when the lead has none", () => {
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    const make = ui.getByRole("button", { name: "Ajánlat elkészítése" }) as HTMLButtonElement;
    fireEvent.change(ui.getByLabelText(/Nettó ár/), { target: { value: "480000" } });
    expect(make.disabled).toBe(true);
    fireEvent.change(ui.getByLabelText(/Cég neve/), { target: { value: "Minta Kft." } });
    expect(make.disabled).toBe(false);
  });
});
