import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { CallCell } from "./CallCell";

describe("the call button of a row", () => {
  beforeEach(() => push.mockReset());
  const tap = (keys = {}) => {
    render(<CallCell tel="tel:+36300000001" name="Minta Kft." href="/leads?owner=2&lead=7" />);
    const link = screen.getByRole("link", { name: /Minta Kft\./ });
    expect(link).toHaveAttribute("href", "tel:+36300000001");
    return fireEvent.click(link, keys);
  };
  it("dials, and opens the opportunity in call mode, where the result is logged", () => {
    expect(tap()).toBe(true); // not prevented: the number is dialled
    expect(push).toHaveBeenCalledWith("/leads?owner=2&lead=7&mode=call", { scroll: false });
  });
  it("with a key held it only dials", () => {
    tap({ metaKey: true });
    expect(push).not.toHaveBeenCalled();
  });
});
