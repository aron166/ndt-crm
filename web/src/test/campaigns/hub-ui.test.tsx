import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));
const createCampaignAction = vi.fn();
const requestSpecificationAction = vi.fn();
vi.mock("@/app/actions/campaign-hub", () => ({
  createCampaignAction: (...a: unknown[]) => createCampaignAction(...a),
  requestSpecificationAction: (...a: unknown[]) => requestSpecificationAction(...a),
  updateCampaignAction: vi.fn(), adoptProposedStepsAction: vi.fn(), saveStepsAction: vi.fn(),
}));

import { CreateCampaignForm } from "@/app/(app)/campaigns/new/CreateCampaignForm";
import { RunningStrip } from "@/components/campaigns/RunningStrip";
import { REPORT_UI } from "@/lib/reports/labels";
import { SpecifyPanel } from "@/app/(app)/campaigns/[slug]/SpecifyPanel";

beforeEach(() => vi.clearAllMocks());

describe("Új kampány", () => {
  it("starts as a sequence: e-mail first, then the call", () => {
    render(<CreateCampaignForm users={[]} />);
    expect((screen.getByRole("radio", { name: /^Sequence/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Step 1 channel") as HTMLSelectElement).value).toBe("email");
    expect((screen.getByLabelText("Step 2 channel") as HTMLSelectElement).value).toBe("call");
  });
  it("a cold-call campaign offers calls only", async () => {
    render(<CreateCampaignForm users={[]} />);
    await userEvent.click(screen.getByRole("radio", { name: /^Cold call/ }));
    const sel = screen.getByLabelText("Step 1 channel");
    expect(within(sel).getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual(["call"]);
    expect(screen.queryByLabelText("Step 2 channel")).toBeNull();
  });
  it("ad is content only: no step editor, honest note", async () => {
    render(<CreateCampaignForm users={[]} />);
    await userEvent.click(screen.getByRole("radio", { name: /^Ad/ }));
    expect(screen.queryByLabelText("Step 1 channel")).toBeNull();
    expect(screen.getByText(/content only/)).toBeTruthy();
  });
  it("saves a draft with the steps and opens the campaign", async () => {
    createCampaignAction.mockResolvedValue({ ok: true, slug: "budapest" });
    render(<CreateCampaignForm users={[{ id: 3, name: "Péter" }]} />);
    await userEvent.type(screen.getByLabelText("Name"), "Budapest");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(createCampaignAction).toHaveBeenCalledWith(expect.objectContaining({ name: "Budapest", kind: "sequence", steps: [expect.objectContaining({ channel: "email" }), expect.objectContaining({ channel: "call", wait_days: 3 })] }));
    expect(push).toHaveBeenCalledWith("/campaigns/budapest");
  });
  it("shows the server's refusal", async () => {
    createCampaignAction.mockResolvedValue({ error: "Sorozatban az e-mail lépés az első" });
    render(<CreateCampaignForm users={[]} />);
    await userEvent.type(screen.getByLabelText("Name"), "X");
    await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
    expect(screen.getByRole("alert").textContent).toMatch(/e-mail lépés az első/);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Futó kampányok", () => {
  const stats = { audience: 76, needsContact: 0, needsEmail: 4, touched: 38, replied: 6, promoted: 5, booked: 2, declined: 1, unreachable: 0,
    byStep: [{ step: 1, touched: 30, replied: 6, promoted: 1 }, { step: 2, touched: 12, replied: 0, promoted: 4 }],
    byDay: [{ day: "2026-11-16", touches: 20, replies: 3, promoted: 2 }] };
  it("shows totals, then by step and by day", async () => {
    render(<RunningStrip rows={[{ campaign: { slug: "bp", name: "Budapest indulás", kind: "sequence" }, stats }]} />);
    expect(screen.getByText("76")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "By step" }));
    expect(screen.getByText("Step 2")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "By day" }));
    expect(screen.getByText("2026-11-16")).toBeTruthy();
  });
  it("Bevétel view: zero deals says so; a won deal shows its value per segment", async () => {
    const cell = { leads: 0, converted: 0, convertedValue: 0, won: 0, wonValue: 0, otherCurrency: 0 };
    const none = { total: cell, bySegment: [], byChannel: [], bySource: [], byCampaign: [] };
    const row = { campaign: { slug: "bp", name: "Budapest indulás", kind: "sequence" }, stats };
    const { unmount } = render(<RunningStrip rows={[{ ...row, revenue: none }]} />);
    await userEvent.click(screen.getByRole("button", { name: "Revenue" }));
    expect(screen.getByText(REPORT_UI.revenueNone)).toBeTruthy();
    unmount();
    const won = { ...cell, leads: 3, converted: 1, convertedValue: 500000, won: 1, wonValue: 500000 };
    const { unmount: unmount2 } = render(<RunningStrip rows={[{ ...row, revenue: { ...none, total: won, bySegment: [{ key: "A", ...won }] } }]} />);
    await userEvent.click(screen.getByRole("button", { name: "Revenue" }));
    expect(screen.getByText(new RegExp(`^${REPORT_UI.revenueSegment}: A`))).toBeTruthy();
    expect(screen.getAllByText(/500[\s,]?000/).length).toBeGreaterThan(0);
    unmount2();
    render(<RunningStrip rows={[{ ...row, revenue: { ...none, total: { ...won, otherCurrency: 2 }, byChannel: [{ key: "landing", ...won }] } }]} />);
    await userEvent.click(screen.getByRole("button", { name: "Revenue" }));
    expect(screen.getByText(REPORT_UI.revenueOtherCurrency(2))).toBeTruthy();
  });
  it("says so when nothing runs", () => {
    render(<RunningStrip rows={[]} />);
    expect(screen.getByText("No running campaigns.")).toBeTruthy();
  });
});

describe("Specifikáció AI-val", () => {
  it("shows each proposed asset's state in the approval pipeline and the agent endpoint", () => {
    render(<SpecifyPanel slug="bp" editable canAdoptSteps proposal={{ brief: { offer: "x" }, steps: [{ channel: "email" }], assets: [{ item_id: 5, step_position: 1 }, { item_id: 6, step_position: 2 }], proposed_by: "corvid" }}
      assets={[{ id: 5, title: "E-mail 1", status: "in_review", version: 1 }, { id: 6, title: "Szkript", status: "live", version: 2 }]} />);
    expect(screen.getByText(/Content: in review/)).toBeTruthy();
    expect(screen.getByText(/Content: approved/)).toBeTruthy();
    expect(screen.getByText(/POST \/api\/campaigns\/bp\/specify/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Adopt steps" })).toBeTruthy();
  });
  it("steps are adoptable only on a draft with per-member steps (not running, not content only)", () => {
    render(<SpecifyPanel slug="bp" editable proposal={{ brief: { offer: "x" }, steps: [{ channel: "email" }] }} assets={[]} />);
    expect(screen.queryByRole("button", { name: "Adopt steps" })).toBeNull();
    expect(screen.getByRole("button", { name: "Adopt brief" })).toBeTruthy();
  });
  it("with no proposal there is nothing to adopt", () => {
    render(<SpecifyPanel slug="bp" editable proposal={null} assets={[]} />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("asking an agent from the panel (item 6)", () => {
  it("prefills what is missing and records a request; the CRM calls no model", async () => {
    requestSpecificationAction.mockResolvedValue({ ok: true, created: true });
    render(<SpecifyPanel slug="bp" editable proposal={null} assets={[]} canRequest missing={["goal and offer", "content for step 2 (Call)"]} />);
    await userEvent.click(screen.getByRole("button", { name: "Ask an agent" }));
    expect((screen.getByLabelText("What do you want from the agent?") as HTMLTextAreaElement).value).toBe("Missing: goal and offer, content for step 2 (Call).");
    await userEvent.click(screen.getByRole("button", { name: "Send request" }));
    expect(requestSpecificationAction).toHaveBeenCalledWith("bp", "Missing: goal and offer, content for step 2 (Call).");
    expect(screen.getByRole("status").textContent).toMatch(/Request saved/);
  });
  it("no request on a running campaign", () => {
    render(<SpecifyPanel slug="bp" editable proposal={null} assets={[]} canRequest={false} />);
    expect(screen.queryByRole("button", { name: "Ask an agent" })).toBeNull();
  });
});
