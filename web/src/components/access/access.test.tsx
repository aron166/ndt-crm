import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AccessProvider, SettingsGate, useCan } from "./Access";

vi.mock("@/app/actions/leads", () => ({ saveQualificationQuestions: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { QualificationQuestionsClient } from "@/app/(app)/leads/setup/QualificationQuestionsClient";

const Delete = () => (useCan("records.delete") ? <button>Delete</button> : null);

describe("what a person may do, on screen", () => {
  it("hides a button the server would refuse and shows it to someone who may", () => {
    const { rerender } = render(<AccessProvider permissions={[]}><Delete /></AccessProvider>);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<AccessProvider permissions={["records.delete"]}><Delete /></AccessProvider>);
    expect(screen.getByRole("button")).toBeInTheDocument();
  });
  it("switches the fields of a settings screen off and says why", () => {
    const { rerender } = render(<AccessProvider permissions={[]}><SettingsGate><input /></SettingsGate></AccessProvider>);
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.getByText(/An admin can change them/)).toBeInTheDocument();
    rerender(<AccessProvider permissions={["settings.manage"]}><SettingsGate><input /></SettingsGate></AccessProvider>);
    expect(screen.getByRole("textbox")).toBeEnabled();
    expect(screen.queryByText(/An admin can change them/)).toBeNull();
  });
  it("still lets someone who may only read switch between the question sets", async () => {
    render(<AccessProvider permissions={[]}><QualificationQuestionsClient questions={[]} sets={[{ key: "a", label: "One" }, { key: "b", label: "Two" }] as never} introUrl="" /></AccessProvider>);
    await userEvent.click(screen.getByRole("tab", { name: "Two" }));
    expect(screen.getByRole("tab", { name: "Two" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: /Save/ })).toBeDisabled();
  });
});
