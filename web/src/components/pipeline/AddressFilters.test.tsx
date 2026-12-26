import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));
import { AddressFilters } from "./AddressFilters";

const row = (params: Record<string, string>) => (
  <AddressFilters
    path="/work" params={params} current="open" search="Customer" views={[{ key: "open", label: "Open", count: 3, href: "/work" }]}
    picks={[{ key: "owner", label: "Owner", value: params.owner ?? "", options: [{ value: "2", label: "Minta" }] }]}
  />
);
const field = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Customer" });

describe("the filter row that lives in the address", () => {
  beforeEach(() => { replace.mockReset(); vi.useFakeTimers(); });

  it("asks once, a moment after the last letter, and keeps the other filters", () => {
    render(row({ owner: "2" }));
    fireEvent.change(field(), { target: { value: "ba" } });
    fireEvent.change(field(), { target: { value: "bakony " } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(replace.mock.calls).toEqual([["/work?owner=2&q=bakony", { scroll: false }]]);
  });
  it("a select takes the typed word with it, and an empty one leaves the address", () => {
    render(row({ owner: "2", q: "duna" }));
    fireEvent.change(field(), { target: { value: "zala" } });
    fireEvent.change(screen.getAllByRole("combobox", { name: "Owner" })[0], { target: { value: "" } });
    act(() => { vi.advanceTimersByTime(300); });
    expect(replace.mock.calls).toEqual([["/work?q=zala", { scroll: false }]]);
  });
  it("the field follows an address that was cleared elsewhere, but not while somebody types", () => {
    const { rerender } = render(row({ q: "duna" }));
    rerender(row({}));
    expect(field().value).toBe("");
    field().focus();
    fireEvent.change(field(), { target: { value: "zal" } });
    rerender(row({ q: "za" }));
    expect(field().value).toBe("zal");
  });
});
