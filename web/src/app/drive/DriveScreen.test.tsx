import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { logLeadCall } = vi.hoisted(() => ({ logLeadCall: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("@/app/actions/leads", () => ({ logLeadCall }));
import { readCallNote, writeCallNote } from "@/lib/leads/call-note";
import { DriveScreen } from "./DriveScreen";

const lead = { id: 7, stage: "contacting", companyName: "Minta Kft.", personName: null, phone: null, city: null, tier: null, serviceInterest: null, message: null, lastNote: null, apropo: [], callbackAt: null };

describe("drive list: the note left on the lead page", () => {
  beforeEach(() => { sessionStorage.clear(); writeCallNote(7, "Régi jegyzet"); });
  const log = () => {
    render(<DriveScreen initialQueue={[lead]} />);
    fireEvent.change(document.querySelector("textarea")!, { target: { value: "Nem vette fel" } });
    fireEvent.click(screen.getByRole("button", { name: "Nem vette fel" }));
  };

  it("is gone once the call is logged here", async () => {
    logLeadCall.mockResolvedValue({ success: true });
    log();
    await waitFor(() => expect(readCallNote(7)).toBe(""));
  });
  it.each(["Rossz szám", "Nem érdekli", "Diszkvalifikált"])("asks before '%s' ends an ordered job", (name) => {
    logLeadCall.mockReset();
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<DriveScreen initialQueue={[{ ...lead, stage: "ordered" }]} />);
    fireEvent.change(document.querySelector("textarea")!, { target: { value: "Hívás" } });
    fireEvent.click(screen.getByRole("button", { name }));
    const why = screen.queryByPlaceholderText(/Miért veszett el/);
    if (why) { fireEvent.change(why, { target: { value: "Nem kell" } }); fireEvent.click(screen.getByRole("button", { name: "Mentés" })); }
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("véget ér a megrendelt munka"));
    expect(logLeadCall).not.toHaveBeenCalled();
    ask.mockRestore();
  });
  it("does not offer 'accepted': the server takes it only while an offer is out", () => {
    render(<DriveScreen initialQueue={[lead]} />);
    expect(screen.getByRole("button", { name: "Ajánlatot kér" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Elfogadta az ajánlatot" })).toBeNull();
  });
  it("stays when the log failed", async () => {
    logLeadCall.mockResolvedValue({ error: "Nem sikerült" });
    log();
    await screen.findByText("Nem sikerült");
    expect(readCallNote(7)).toBe("Régi jegyzet");
  });
});
