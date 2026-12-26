import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { Dial } from "./Dial";

describe("Dial", () => {
  beforeEach(() => push.mockReset());
  /** True when the browser follows the link too, so the phone dials. */
  const tap = (href: string, click: object = {}, phone = "+36 30 000 0001") => {
    render(<Dial phone={phone} name="Minta Kft." href={href}>Call</Dial>);
    return fireEvent.click(screen.getByRole("link", { name: `Call Minta Kft., ${phone}` }), click);
  };

  it("dials, and opens the opportunity where the call is logged", () => {
    expect(tap("/leads/7")).toBe(true);
    expect(screen.getByRole("link")).toHaveAttribute("href", "tel:+36300000001");
    expect(push).toHaveBeenCalledExactlyOnceWith("/leads/7?mode=call");
  });
  it("keeps a query that is already there", () => {
    tap("/leads/7?from=ma");
    expect(push).toHaveBeenCalledExactlyOnceWith("/leads/7?from=ma&mode=call");
  });
  it("leaves the address of another page alone", () => {
    tap("/companies/3");
    expect(push).toHaveBeenCalledExactlyOnceWith("/companies/3");
  });
  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }])("a click for a new window (%o) leaves this page where it is", (keys) => {
    tap("/leads/7", keys);
    expect(push).not.toHaveBeenCalled();
  });
  it("a number that cannot be dialled leads to the page", () => {
    tap("/leads/7?from=ma", {}, "none");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/leads/7?from=ma");
  });
});
