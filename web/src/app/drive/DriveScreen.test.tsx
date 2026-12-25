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
    fireEvent.click(screen.getByRole("button", { name: "No answer" }));
  };

  it("is gone once the call is logged here", async () => {
    logLeadCall.mockResolvedValue({ success: true });
    log();
    await waitFor(() => expect(readCallNote(7)).toBe(""));
  });
  it("does not offer 'accepted': the server takes it only while an offer is out", () => {
    render(<DriveScreen initialQueue={[lead]} />);
    expect(screen.getByRole("button", { name: "Wants an offer" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accepted the offer" })).toBeNull();
  });
  it("stays when the log failed", async () => {
    logLeadCall.mockResolvedValue({ error: "Nem sikerült" });
    log();
    await screen.findByText("Nem sikerült");
    expect(readCallNote(7)).toBe("Régi jegyzet");
  });
});
