import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const search = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("@/app/actions/search", () => ({ globalSearch: search }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { CommandPalette } from "./CommandPalette";

const NONE = { companies: [], persons: [], tasks: [], tags: [] };
const town = (id: number, name: string) => ({ ...NONE, companies: [{ id, name, city: "Pécs", pipelineStatus: null }] });

// jsdom knows <dialog> but not showModal, close and scrollIntoView.
beforeEach(() => {
  search.mockReset(); push.mockReset();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; this.querySelector("input")?.focus(); };
  HTMLDialogElement.prototype.close = function () { if (this.open) { this.open = false; this.dispatchEvent(new Event("close")); } };
  Element.prototype.scrollIntoView = () => {};
});

it("is a named window with a named field, and the page behind stands still while it is open", () => {
  const { rerender } = render(<CommandPalette open onClose={() => {}} />);
  expect(screen.getByRole("dialog", { name: "Search" })).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Search" })).toHaveFocus();
  expect(document.documentElement.style.overflow).toBe("hidden");
  rerender(<CommandPalette open={false} onClose={() => {}} />);
  expect(document.documentElement.style.overflow).toBe("");
  expect(screen.queryByRole("combobox")).toBeNull();
});

it("arrows choose, Enter opens the chosen one and closes the window", async () => {
  search.mockResolvedValue({ ...town(7, "Minta Kft."), persons: [{ id: 3, firstName: "Anna", lastName: "Teszt", email: null, company: "Minta Kft." }] });
  const onClose = vi.fn(), user = userEvent.setup();
  render(<CommandPalette open onClose={onClose} />);
  await user.keyboard("minta");
  await screen.findByRole("option", { name: /Minta Kft\..*Pécs/ });
  expect(screen.getAllByRole("option").map((o) => o.getAttribute("aria-selected"))).toEqual(["true", "false"]);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(push).toHaveBeenCalledWith("/persons/3");
  expect(onClose).toHaveBeenCalled();
});

it("a slow answer to an older word never replaces the newer one", async () => {
  let old!: (r: object) => void;
  search.mockImplementation((q: string) => (q === "a" ? new Promise((r) => { old = r; }) : Promise.resolve(town(2, "Right"))));
  const user = userEvent.setup();
  render(<CommandPalette open onClose={() => {}} />);
  await user.keyboard("a");
  await waitFor(() => expect(search).toHaveBeenCalledWith("a"));
  await user.keyboard("b");
  await screen.findByRole("option", { name: /Right/ });
  await act(async () => old(town(1, "Wrong")));
  expect(screen.queryByText("Wrong")).toBeNull();
});

it("says so when there is nothing", async () => {
  search.mockResolvedValue(NONE);
  render(<CommandPalette open onClose={() => {}} />);
  await userEvent.setup().keyboard("zzz");
  expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
});

it("no connection: says so and keeps the word, and the next letter asks again", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  search.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const user = userEvent.setup();
  render(<CommandPalette open onClose={() => {}} />);
  await user.keyboard("min");
  expect(await screen.findByText(/No connection/)).toBeInTheDocument();
  expect(screen.getByRole("combobox")).toHaveValue("min");
  search.mockResolvedValue(town(7, "Minta Kft."));
  await user.keyboard("t");
  await screen.findByRole("option", { name: /Minta Kft/ });
  expect(screen.queryByText(/No connection/)).toBeNull();
  log.mockRestore();
});
