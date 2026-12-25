import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/leads", () => ({ saveLeadQualification: save }));

import { callGuide } from "@/lib/leads/call-guide";
import { CallGuidePanel } from "./CallGuidePanel";

const guide = callGuide({ kind: "new", offerType: "service", source: "Website", caller: "Minta Péter", spoke: false, offer: null });
const open = (known = ["goal", "concrete", "size"], answers = {}) => {
  render(<CallGuidePanel leadId={7} guide={guide} answers={answers} known={known} />);
  fireEvent.click(screen.getByRole("button", { name: /^Questions/ }));
};
beforeEach(() => save.mockReset().mockResolvedValue({ success: true }));
afterEach(cleanup);

describe("the script on a call", () => {
  it("one tap saves one answer", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "fal" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(7, { concrete: "fal" }));
    expect(screen.getByRole("button", { name: "fal" }).getAttribute("aria-pressed")).toBe("true");
  });
  it("says so and takes the mark back when it was not saved", async () => {
    save.mockResolvedValue({ error: "hiba" });
    open();
    fireEvent.click(screen.getByRole("button", { name: "fal" }));
    expect((await screen.findByRole("alert")).textContent).toContain("was not saved");
    expect(screen.getByRole("button", { name: "fal" }).getAttribute("aria-pressed")).toBe("false");
  });
  it("typing is saved when the field is left, and only if it changed", async () => {
    open(undefined, { size: "6 pont" });
    const field = screen.getByRole("textbox", { name: /mekkora felület/ });
    fireEvent.blur(field);
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "8 pont" } }); fireEvent.blur(field);
    await waitFor(() => expect(save).toHaveBeenCalledWith(7, { size: "8 pont" }));
  });
  it("a question this business does not keep is only shown", () => {
    open(["goal"]);
    expect(screen.getByText("Milyen szerkezetről van szó?")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "fal" })).toBeNull();
  });
});
