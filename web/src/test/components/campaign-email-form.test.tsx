import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const save = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/sender-profile", () => ({ saveOutreachSettings: save }));
import { CampaignEmailForm } from "@/app/(app)/settings/profile/CampaignEmailForm";
import { AccessProvider, SettingsGate } from "@/components/access/Access";

beforeEach(() => save.mockReset());

describe("Campaign emails on the sender profile page", () => {
  it("shows what is stored and saves both fields", async () => {
    save.mockResolvedValue({ ok: true });
    render(<CampaignEmailForm replyTo="regi@ceg.hu" footer="Régi" />);
    const reply = screen.getByLabelText("Reply-to address");
    const footer = screen.getByLabelText(/^Footer/);
    expect([reply, footer].map((f) => (f as HTMLInputElement).value)).toEqual(["regi@ceg.hu", "Régi"]);
    await userEvent.clear(reply); await userEvent.type(reply, "uj@ceg.hu");
    await userEvent.clear(footer); await userEvent.type(footer, "Leiratkozás: válaszoljon");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith({ replyTo: "uj@ceg.hu", footer: "Leiratkozás: válaszoljon" });
    expect((await screen.findByRole("status")).textContent).toBe("Saved.");
  });

  it("a refused save says why", async () => {
    save.mockResolvedValue({ ok: false, error: "Invalid reply-to address" });
    render(<CampaignEmailForm replyTo="" footer="x" />);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Invalid reply-to address");
  });

  it("someone who may not change settings sees it switched off", () => {
    render(<AccessProvider permissions={[]}><SettingsGate><CampaignEmailForm replyTo="" footer="x" /></SettingsGate></AccessProvider>);
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).matches(":disabled")).toBe(true);
  });
});
