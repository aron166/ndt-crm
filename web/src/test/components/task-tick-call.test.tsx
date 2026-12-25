import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const act = vi.hoisted(() => ({ getLeadStagePrompt: vi.fn(), logLeadCall: vi.fn(), completeTask: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/leads", () => ({ getLeadStagePrompt: act.getLeadStagePrompt, logLeadCall: act.logLeadCall }));
vi.mock("@/app/actions/tasks", () => ({ completeTask: act.completeTask }));
vi.mock("@/app/actions/calls", () => ({ correctCallOutcome: vi.fn() }));
vi.mock("@/app/actions/interactions", () => ({ logInteraction: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));

import { useTaskCompletion } from "@/components/useTaskCompletion";

function Tick({ type = "call", leadId = 7, title = "Visszahívás: Kiss Anna" }: { type?: string; leadId?: number; title?: string }) {
  const { complete, logModal } = useTaskCompletion();
  return <><button onClick={() => complete({ id: 5, title, type, companyId: 3, personId: null, leadId })}>kész</button>{logModal}</>;
}

beforeEach(() => {
  vi.clearAllMocks();
  act.completeTask.mockResolvedValue(undefined);
  act.logLeadCall.mockResolvedValue({ success: true, bookingConflicts: [] });
  act.getLeadStagePrompt.mockResolvedValue({ leadId: 7, currentStatus: "offer_sent", title: "Kiss Anna", statuses: [{ key: "offer_sent", label: "Ajánlat kiküldve", description: null }] });
});

describe("ticking off a lead's call task", () => {
  it("asks for the call result and logs it on the lead", async () => {
    render(<Tick />);
    fireEvent.click(screen.getByText("kész"));
    expect(await screen.findByText("Hívás eredménye")).toBeTruthy();
    expect(screen.getByText("Kiss Anna")).toBeTruthy();
    expect(screen.queryByText("Melyik fázisba kerüljön?")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/Mi hangzott el/), { target: { value: "Nem vette fel" } });
    fireEvent.click(screen.getByRole("button", { name: "Rögzítés" }));
    await waitFor(() => expect(act.logLeadCall).toHaveBeenCalledWith(7, expect.objectContaining({ outcome: "no_answer", note: "Nem vette fel" })));
    await waitFor(() => expect(screen.queryByText("Hívás eredménye")).toBeNull());
  });

  it("offers the results that can be true in the lead's stage", async () => {
    render(<Tick />);
    fireEvent.click(screen.getByText("kész"));
    await screen.findByText("Hívás eredménye");
    expect(screen.getByRole("option", { name: "Elfogadta az ajánlatot" })).toBeTruthy();
  });

  it("asks nothing when the lead is closed, or when the tick was refused", async () => {
    act.getLeadStagePrompt.mockResolvedValue(null);
    const { unmount } = render(<Tick />);
    fireEvent.click(screen.getByText("kész"));
    await waitFor(() => expect(act.getLeadStagePrompt).toHaveBeenCalledWith(5));
    expect(screen.queryByText("Hívás eredménye")).toBeNull();
    unmount();
    act.getLeadStagePrompt.mockClear();
    act.completeTask.mockResolvedValue({ error: "nem" });
    render(<Tick />);
    fireEvent.click(screen.getByText("kész"));
    await waitFor(() => expect(act.completeTask).toHaveBeenCalledTimes(2));
    expect(act.getLeadStagePrompt).not.toHaveBeenCalled();
  });

  it("the question about a saved call logs nothing: the call is on the lead already, and one agreed since must stay", async () => {
    render(<Tick title="Kimenetel megerősítése: Kiss Anna" />);
    fireEvent.click(screen.getByText("kész"));
    expect(await screen.findByText("Melyik fázisba kerüljön?")).toBeTruthy();
    expect(screen.queryByText("Hívás eredménye")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Marad ahol van" }));
    await waitFor(() => expect(screen.queryByText("Melyik fázisba kerüljön?")).toBeNull());
    expect(act.logLeadCall).not.toHaveBeenCalled();
  });

  it("any other task of a lead still asks for the stage", async () => {
    render(<Tick type="internal" />);
    fireEvent.click(screen.getByText("kész"));
    expect(await screen.findByText("Melyik fázisba kerüljön?")).toBeTruthy();
  });
});
