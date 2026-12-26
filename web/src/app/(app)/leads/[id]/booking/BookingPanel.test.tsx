import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getLeadSite: vi.fn(), postSlots: vi.fn(), postCheck: vi.fn(), postBooking: vi.fn() }));
vi.mock("./booking-api", () => api);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { BookingPanel } from "./BookingPanel";

const town = { id: 1, name: "Győr", county: "Győr-Moson-Sopron", district: null, lat: 47, lng: 17, postcodes: ["9021"] };
const leg = { stop: null, drive: null, gapMinutes: null };
const slot = {
  machineId: 1, startsAt: "2027-01-12T09:00:00.000Z", endsAt: "2027-01-12T10:30:00.000Z", feasible: true, flags: [], before: leg, after: leg, dayStops: [],
  leaveBaseAt: null, homeAt: null, dayDriveMinutes: 0, addedDriveMinutes: 0, cost: 0, reason: "earliest", bundles: [],
};

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2027-01-10T08:00:00Z") });
  vi.clearAllMocks();
  api.getLeadSite.mockResolvedValue({ ok: true, data: { settlement: town, address: null, source: "stated" } });
  api.postSlots.mockResolvedValue({ ok: true, data: { site: town, kind: "single_machine_demo", minutes: 90, from: "2027-01-11T00:00:00.000Z", machines: [{ id: 1, name: "Gép", base: town }], slots: [slot] } });
  api.postCheck.mockResolvedValue({ ok: false, status: 500, error: "x" });
  api.postBooking.mockResolvedValue({ ok: true, data: { success: true, taskId: 9 } });
});
afterEach(() => vi.useRealTimers());

describe("BookingPanel", () => {
  it("sends the stage step together with the booking", async () => {
    render(<BookingPanel leadId={5} leadOpen eventFor={(kind) => (kind === "job" ? undefined : "demo_booked")} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Book (?!a time)/ }));
    await waitFor(() => expect(api.postBooking).toHaveBeenCalledWith(expect.objectContaining({ kind: "single_machine_demo", event: "demo_booked" })));
  });

  it("keeps the site, the address and the chosen time when the booking cannot be saved", async () => {
    api.postBooking.mockResolvedValue({ ok: false, status: 0, error: "No connection to the server." });
    render(<BookingPanel leadId={5} leadOpen />);
    const button = await screen.findByRole("button", { name: /^Book (?!a time)/ });
    const name = button.textContent;
    fireEvent.change(screen.getByLabelText(/^Address/), { target: { value: "Teszt utca 1." } });
    fireEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toBe("No connection to the server.");
    expect((screen.getByLabelText(/^Address/) as HTMLInputElement).value).toBe("Teszt utca 1.");
    expect(screen.getByRole("button", { name: /^Book (?!a time)/ }).textContent).toBe(name);
  });

  it("says the old visit was missed once its time passes, also while the panel stays open", async () => {
    render(<BookingPanel leadId={5} leadOpen openFor={() => ({ old: { id: 3, at: Date.parse("2027-01-10T08:05:00Z") }, keep: [] })} />);
    expect(await screen.findByText(/replaces the current one/)).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(6 * 60_000));
    expect(screen.getByText(/closed as missed/)).toBeTruthy();
  });

  describe.each(["job", "private"] as const)("a site visit (%s) that has a day still ahead", (initialKind) => {
    const open = () => render(<BookingPanel leadId={5} leadOpen initialKind={initialKind} openFor={() => ({ old: { id: 3, at: Date.parse("2027-01-11T09:00:00Z") }, keep: [2] })} />);
    const book = async () => fireEvent.click(await screen.findByRole("button", { name: /^Book (?!a time)/ }));
    it("names its date and shows no time until one of the two is chosen", async () => {
      open();
      expect(await screen.findByText(/11 Jan, 10:00/)).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(screen.queryByRole("button", { name: /^Book (?!a time)/ })).toBeNull();
      expect(api.postSlots).not.toHaveBeenCalled();
    });
    it("moves it", async () => {
      open();
      fireEvent.click(await screen.findByRole("button", { name: "Move it" }));
      await book();
      await waitFor(() => expect(api.postBooking).toHaveBeenCalledWith(expect.objectContaining({ replaceTaskId: 3, keepTaskIds: [2] })));
    });
    it("'One more visit' keeps both", async () => {
      open();
      fireEvent.click(await screen.findByRole("button", { name: "One more visit" }));
      await book();
      await waitFor(() => expect(api.postBooking).toHaveBeenCalledWith(expect.objectContaining({ keepTaskIds: [3, 2] })));
      expect(api.postBooking.mock.calls[0][0]).not.toHaveProperty("replaceTaskId");
    });
  });
});
