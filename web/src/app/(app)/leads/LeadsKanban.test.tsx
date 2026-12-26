import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { LeadStatusDef } from "@/lib/leads/statuses";
import type { Lead } from "./LeadCard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams("view=board") }));
vi.mock("@/app/actions/leads", () => ({ deleteLead: vi.fn() }));
vi.mock("@/components/access/Access", () => ({ useCan: () => true }));
vi.mock("@/components/DeleteCardDialog", () => ({ DeleteCardDialog: () => null }));
vi.mock("./CallOutcomeModal", () => ({ CallOutcomeModal: (p: { open: boolean; leadId: number; stage: string; title: string }) => (p.open ? <p role="note">{`${p.leadId}: ${p.stage}, ${p.title}`}</p> : null) }));
vi.mock("@/components/LeadMoveDialog", () => ({ LeadMoveDialog: (p: { leadId: number; from: string; targetLabel: string }) => <p role="alert">{`${p.leadId}: ${p.from} to ${p.targetLabel}`}</p> }));
import { LeadsKanban, type BoardColumn } from "./LeadsKanban";

const stages = [["new", "New"], ["contacting", "Calling"], ["discovery_booked", "Meeting booked"], ["qualified", "Qualified"], ["lost", "Lost"]].map(([key, label]) => ({ key, label })) as LeadStatusDef[];
const col = (kind: BoardColumn["kind"], label: string, count = 0): BoardColumn => ({ kind, label, count, value: 0, all: `/leads?kind=${kind}`, about: [], order: false });
const card = (over: Partial<Lead>): Lead => ({
  id: 1, status: "new", kind: "new", outcome: "open", word: null, value: null, tier: null, owner: null, company: { id: 1, name: "Minta Kft." }, contact: null, subject: null, serviceInterest: null, customFields: null, sourceApp: null,
  createdAt: "2026-12-01T09:00:00.000Z", attempts: 0, recallDate: null, lostReason: null, held: false, nextAction: null, nextDue: null, callbackDueAt: null, firstContactMin: null, tierFlag: null, lastContactAt: null,
  moves: [{ stage: "contacting", kind: "working", label: "Calling" }, { stage: "discovery_booked", kind: "working", label: "Meeting booked" }, { stage: "lost", kind: "lost", label: "Lost" }], ...over,
});
const board = (leads: Lead[]) => <LeadsKanban columns={[col("new", "New", 70), col("working", "Working"), col("qualified", "Qualified"), col("lost", "Lost")]} leads={leads} stages={stages} scriptVariants={[]} />;
const show = (lead: Lead) => render(board([lead]));
const drop = (on: string) => { fireEvent.dragStart(screen.getByRole("article")); const to = screen.getByRole("region", { name: on }); fireEvent.dragOver(to); fireEvent.drop(to); };

it("a column with two stages asks which one, a column with one asks nothing more", () => {
  show(card({}));
  drop("Working");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Meeting booked" }));
  expect(screen.getByRole("alert").textContent).toBe("1: new to Meeting booked");
  drop("Lost");
  expect(screen.getByRole("alert").textContent).toBe("1: new to Lost");
});
it("where the rules do not let it go, and in its own column, nothing happens", () => {
  show(card({}));
  fireEvent.dragStart(screen.getByRole("article"));
  expect(screen.getByRole("region", { name: "Qualified" }).hasAttribute("data-shut")).toBe(true);
  drop("Qualified"); drop("New");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("the menu of a card has every one of these moves, also inside its column", async () => {
  show(card({ status: "contacting", kind: "working", word: "Calling", moves: [{ stage: "discovery_booked", kind: "working", label: "Meeting booked" }, { stage: "qualified", kind: "qualified", label: "Qualified" }, { stage: "lost", kind: "lost", label: "Lost" }] }));
  fireEvent.click(screen.getByRole("button", { name: "More: Minta Kft." }));
  expect((await screen.findAllByRole("menuitem")).map((m) => m.textContent)).toEqual(["Move to Meeting booked", "Move to Qualified", "Mark as lost", "Delete the lead"]);
  fireEvent.click(screen.getByRole("menuitem", { name: "Move to Meeting booked" }));
  expect(screen.getByRole("alert").textContent).toBe("1: contacting to Meeting booked");
});
it("a head counts them all, and past the last card a link leads to the list", () => {
  show(card({}));
  expect(within(screen.getByRole("region", { name: "New" })).getByRole("link", { name: "All 70 in the list" }).getAttribute("href")).toBe("/leads?kind=new");
});
describe("an open window keeps its card when a refresh takes it off the board", () => {
  it("the choice of a stage", () => {
    const { rerender } = show(card({}));
    drop("Working");
    rerender(board([]));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Meeting booked" }));
    expect(screen.getByRole("alert").textContent).toBe("1: new to Meeting booked");
  });
  it("a move", () => {
    const { rerender } = show(card({ status: "lost", kind: "lost", outcome: "lost", moves: [{ stage: "new", kind: "new", label: "New" }] }));
    drop("New");
    rerender(board([]));
    expect(screen.getByRole("alert").textContent).toBe("1: lost to New");
  });
  it("the result of a call", () => {
    const { rerender } = show(card({}));
    fireEvent.click(screen.getByRole("button", { name: "Log a call: Minta Kft." }));
    rerender(board([]));
    expect(screen.getByRole("note").textContent).toBe("1: new, Minta Kft.");
  });
});
