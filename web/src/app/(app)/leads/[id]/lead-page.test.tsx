import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({ moveLead: vi.fn(), logLeadCall: vi.fn(), createLeadOfferAction: vi.fn(), setLeadOutcomeAction: vi.fn(), acceptOfferAction: vi.fn(), assignLeadAction: vi.fn() }));
const push = vi.hoisted(() => vi.fn());
const query = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/leads/1", useSearchParams: () => new URLSearchParams(query.value),
}));
vi.mock("@/app/actions/leads", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/app/actions/offers", async (orig) => { const real = Object.keys(await orig<object>()); return Object.fromEntries(real.map((k) => [k, (act as Record<string, unknown>)[k] ?? vi.fn()])); });
vi.mock("@/lib/db", () => ({ db: {} }));

import { LeadsKanban } from "../LeadsKanban";
import { LeadDetailClient } from "./LeadDetailClient";
import { CallMode } from "./v2/CallMode";
import { OfferForm } from "./OfferForm";

const none = { out: null, outs: [], draft: null, visits: [], demos: [], demoWorkId: null };
const page = (status: string, deal: object, lead: object = {}, more: object = {}) => {
  const props = {
    lead: {
      id: 1, status, message: null, lostReason: null, outcome: "open", assignedToId: 1, estimatedValue: null, receivedDate: null, createdAt: "2026-12-01T08:00:00Z",
      convertedDealId: null, customFields: null, offerType: "service", intent: null, companyId: 1, campaign: null, source: null, sourceApp: null, subject: null,
      serviceInterest: null, tier: null, nextAction: null, nextDue: null, attempts: 0, company: { id: 1, name: "Minta Kft.", city: null, website: null },
      contact: { id: 1, role: null, email: "anna@example.test", phone: "+36300000001", person: null }, ...lead,
    },
    firstContactMin: null, interactions: [], auditEntries: [], statusHistory: [], datedTasks: [], offers: [], documents: [],
    statuses: [{ key: "won", label: "Accepted" }], users: [], everyone: [], openTasks: [], questions: [], qualification: {}, answerSources: {}, questionSets: [],
    scriptVariants: [], callTypeCounts: [], offersPanel: null, keyFacts: [], leadOpen: true, deal: { ...none, ...deal }, ...more,
  } as unknown as React.ComponentProps<typeof LeadDetailClient>;
  return render(<LeadDetailClient {...props} />);
};

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
beforeEach(() => { vi.clearAllMocks(); query.value = ""; act.moveLead.mockResolvedValue({ success: true }); act.logLeadCall.mockResolvedValue({ success: true, bookingConflicts: [] }); act.setLeadOutcomeAction.mockResolvedValue({ success: true }); });

describe("the lead page", () => {
  it("'Demo held' names the demo it closes and sends its id", async () => {
    page("demo_booked", { demos: [{ id: 44, at: Date.now() + 8 * 86_400_000 }, { id: 43, at: Date.now() - 86_400_000 }] });
    fireEvent.click(screen.getByRole("button", { name: /^Demo held.*\d/ }));
    await waitFor(() => expect(act.moveLead).toHaveBeenCalledWith(1, "demo_done", { event: "demo_delivered", visitTaskId: 43 }));
  });

});

describe("a call that could not be saved", () => {
  it("does not stay on the page as logged", async () => {
    query.value = "mode=call";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Nincs felelős" }, { status: 422 })));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "No answer" }));
    expect(screen.getByText("Saved: No answer.")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(15_000);
    await waitFor(() => expect(screen.getByText("The call was not saved: Nincs felelős")).toBeTruthy());
    expect(screen.queryByText("Saved: No answer.")).toBeNull();
  });
});

describe("a one-tap call result", () => {
  it("is sent in a request that outlives the page when the tab closes right after the tap", async () => {
    query.value = "mode=call";
    const sent = vi.fn(async () => Response.json({ success: true }));
    vi.stubGlobal("fetch", sent);
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "No answer" }));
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
      const button = screen.queryByRole("button", { name: "No answer" });
      if (!button) fireEvent.click(screen.getAllByRole("button", { name: /^Call$/ })[0]);
      fireEvent.click(screen.getByRole("button", { name: "No answer" }));
      window.dispatchEvent(new Event("pagehide"));
      await waitFor(() => expect(sent).toHaveBeenCalledTimes(n));
      return JSON.parse(sent.mock.calls[n - 1][1].body as string).tapId as string;
    };
    const first = await tap(1);
    await waitFor(() => expect(screen.getByText(/The call was not saved/)).toBeTruthy());
    lost = false;
    expect(await tap(2)).toBe(first);
    await new Promise((r) => setTimeout(r, 20));
    expect(await tap(3)).not.toBe(first);
  });

  it("a login page instead of an answer is not 'saved'", async () => {
    query.value = "mode=call";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { headers: { "content-type": "text/html" } })));
    page("contacting", {});
    fireEvent.click(screen.getByRole("button", { name: "No answer" }));
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(screen.getByText(/The call was not saved/)).toBeTruthy());
  });
});

describe("they said yes", () => {
  const MAIN = { id: 7, number: "AJ-7", net: 480_000 }, DEMO = { id: 8, number: "AJ-8", net: 0, demo: true };
  const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
  const says = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: /reply|say/ }), { target: { value: text } });

  it("asks how they said it, makes nothing without proof, and opens the new job", async () => {
    act.acceptOfferAction.mockResolvedValue({ success: true, workId: 31 });
    page("offer_sent", { out: MAIN, outs: [MAIN] });
    fireEvent.click(button(/^Accepted/));
    expect(button("Confirm, make the job").disabled).toBe(true);
    fireEvent.click(button("By email"));
    says("ok");
    expect(button("Confirm, make the job").disabled).toBe(true);
    says("Rendben, kérjük");
    fireEvent.click(button("Confirm, make the job"));
    await waitFor(() => expect(act.acceptOfferAction).toHaveBeenCalledWith(7, { via: "email", note: "Rendben, kérjük" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/work/31"));
    expect(act.moveLead).not.toHaveBeenCalled();
  });

  it("with a demo and a price in hand it asks which one, and says what the yes does", () => {
    page("offer_sent", { out: MAIN, outs: [MAIN, DEMO] });
    fireEvent.click(button(/^Accepted/));
    expect(screen.getByText(/closes the opportunity as accepted/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Which offer?"), { target: { value: "8" } });
    expect(screen.getByText(/The opportunity stays open/)).toBeTruthy();
    expect(button("Confirm the demo")).toBeTruthy();
  });

  it("without an offer that went out there is no 'Accepted', also not on a call", () => {
    page("offer_sent", {});
    expect(screen.queryByRole("button", { name: /^Accepted/ })).toBeNull();
    cleanup();
    query.value = "mode=call";
    page("offer_sent", {});
    expect(screen.queryByRole("button", { name: /^Accepted/ })).toBeNull();
  });

  it("the board cannot say yes for them", () => {
    const board = {
      columns: [{ kind: "offer", label: "Offer sent", count: 1, value: 0, all: "/leads", about: [], order: false }], stages: [], scriptVariants: [],
      leads: [{ id: 1, status: "offer_sent", kind: "offer", moves: [], outcome: "open", company: { id: 1, name: "Minta Kft." }, contact: null, createdAt: "2026-12-01T08:00:00Z", attempts: 0, tasks: [] }],
    } as unknown as React.ComponentProps<typeof LeadsKanban>;
    render(<LeadsKanban {...board} />);
    fireEvent.click(button("More: Minta Kft."));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toContain("Mark as lost");
    expect(screen.queryByRole("menuitem", { name: /won|accepted/i })).toBeNull();
  });
});

describe("a call", () => {
  const call = (stage: string, accepts: string | null) => {
    const onAnswer = vi.fn();
    const { container } = render(<CallMode stage={stage} accepts={accepts} note="" pending={false} onNote={() => {}} onAnswer={onAnswer} onCancel={() => {}} />);
    return { onAnswer, ui: within(container) };
  };
  it("sends the reason that was tapped as a code", () => {
    const { onAnswer, ui } = call("contacting", null);
    fireEvent.click(ui.getByRole("button", { name: "Not wanted" }));
    fireEvent.click(ui.getByRole("button", { name: "Too expensive" }));
    expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "not_interested", lostCode: "price" }));
  });
  it("'Accepted' names the offer, and is missing while none went out", () => {
    expect(call("offer_sent", "AJ-1, nettó 480 000 Ft").ui.getByRole("button", { name: /Accepted/ }).textContent).toContain("AJ-1");
    expect(call("offer_sent", null).ui.queryByRole("button", { name: /Accepted/ })).toBeNull();
  });
});

describe("the offer form", () => {
  it("a rental needs its months, and says the price is for the whole period", () => {
    const { container } = render(<OfferForm leadId={1} offerType="rental" onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    const price = ui.getByLabelText(/whole period/);
    const make = ui.getByRole("button", { name: "Create the offer" }) as HTMLButtonElement;
    fireEvent.change(price, { target: { value: "900000" } });
    expect(make.disabled).toBe(true);
    fireEvent.change(ui.getByLabelText(/months/i), { target: { value: "3" } });
    expect(make.disabled).toBe(false);
  });
  it("shows the company that has this name already, and makes nothing until one is picked", async () => {
    act.createLeadOfferAction.mockResolvedValueOnce({ matches: [{ id: 31, name: "Minta Kft.", city: "Győr" }] }).mockResolvedValue({ success: true });
    const onDone = vi.fn();
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={onDone} onCancel={() => {}} />);
    const ui = within(container);
    fireEvent.change(ui.getByLabelText(/Net price/), { target: { value: "480000" } });
    fireEvent.change(ui.getByLabelText(/Company name/), { target: { value: "minta kft." } });
    fireEvent.click(ui.getByRole("button", { name: "Create the offer" }));
    const old = await ui.findByRole("button", { name: /Minta Kft\., Győr/ });
    expect(onDone).not.toHaveBeenCalled();
    const fresh = ui.getByRole("button", { name: /new company/ }) as HTMLButtonElement;
    await waitFor(() => expect(fresh.disabled).toBe(false)); // shown a moment before the save is over, and locked until then
    fireEvent.click(fresh);
    await waitFor(() => expect(act.createLeadOfferAction).toHaveBeenLastCalledWith(1, expect.objectContaining({ companyName: "minta kft.", newCompany: true })));
    await waitFor(() => expect((old as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(old);
    await waitFor(() => expect(act.createLeadOfferAction).toHaveBeenLastCalledWith(1, expect.objectContaining({ companyId: 31 })));
    fireEvent.change(ui.getByLabelText(/Company name/), { target: { value: "Másik Kft." } });
    expect(ui.queryByRole("button", { name: /new company/ })).toBeNull();
  });
  it("the company buttons wait for a full form, like the submit button", async () => {
    act.createLeadOfferAction.mockResolvedValue({ matches: [{ id: 31, name: "Minta Kft.", city: "Győr" }] });
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    fireEvent.change(ui.getByLabelText(/Net price/), { target: { value: "480000" } });
    fireEvent.change(ui.getByLabelText(/Company name/), { target: { value: "Minta Kft." } });
    fireEvent.click(ui.getByRole("button", { name: "Create the offer" }));
    const picks = [await ui.findByRole("button", { name: /Győr/ }), ui.getByRole("button", { name: /new company/ })] as HTMLButtonElement[];
    await waitFor(() => expect(picks.map((b) => b.disabled)).toEqual([false, false]));
    fireEvent.change(ui.getByLabelText(/Net price/), { target: { value: "" } });
    expect(picks.map((b) => b.disabled)).toEqual([true, true]);
  });
  it("asks for the company when the lead has none", () => {
    const { container } = render(<OfferForm leadId={1} offerType="service" needsCompany onDone={() => {}} onCancel={() => {}} />);
    const ui = within(container);
    const make = ui.getByRole("button", { name: "Create the offer" }) as HTMLButtonElement;
    fireEvent.change(ui.getByLabelText(/Net price/), { target: { value: "480000" } });
    expect(make.disabled).toBe(true);
    fireEvent.change(ui.getByLabelText(/Company name/), { target: { value: "Minta Kft." } });
    expect(make.disabled).toBe(false);
  });
});

describe("a lost one, and the ways to reach them", () => {
  const group = (name: string) => within(screen.getByRole("group", { name }));
  it("without a company and a person it plans nothing: no step line with a 'Set' that schedules a call", () => {
    page("lost", {}, { outcome: "lost", company: null, companyId: null, contact: null });
    expect(screen.queryByRole("button", { name: "Set" })).toBeNull();
    expect(screen.queryByText("Next step")).toBeNull();
  });

  it("the second number is a link too: it is the one to try when the first does not answer", () => {
    page("contacting", {}, { contact: { id: 1, role: null, email: "anna@example.test", phone: "+36300000001; +36 30 000 0002", person: null } });
    expect(screen.getByRole("link", { name: "+36 30 000 0002" }).getAttribute("href")).toBe("tel:+36300000002");
    expect(screen.getByRole("link", { name: "anna@example.test" }).getAttribute("href")).toBe("mailto:anna@example.test");
  });

  it("the number of the Call button is not said again under Details", () => {
    page("contacting", {});
    expect(screen.queryAllByText("+36300000001").filter((el) => !el.closest('a[href^="tel:"].btn'))).toEqual([]);
    expect(group("Actions").getByRole("link").textContent).toBe("Call +36300000001");
  });

  it("one button of the band moves the next step, not two", () => {
    page("contacting", {}, { nextAction: "Call again", nextDue: "2027-01-12T09:00:00Z" });
    expect(screen.getAllByRole("button", { name: /^(Change|Schedule)$/ }).map((b) => b.textContent)).toEqual(["Change", "Change"]); // the other one changes the details
  });

  it("an owner that was not saved goes back, and the page says so", async () => {
    act.assignLeadAction.mockRejectedValue(new TypeError("Failed to fetch"));
    page("contacting", {}, {}, { users: [{ id: 1, name: "Anna" }, { id: 2, name: "Béla" }] });
    const owner = screen.getByRole<HTMLSelectElement>("combobox", { name: "Owner" });
    fireEvent.change(owner, { target: { value: "2" } });
    expect(await screen.findByText("Could not save. Try again.")).toBeTruthy();
    expect(owner.value).toBe("1");
  });
});
