import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { CallButton } from "./CallButton";

describe("CallButton", () => {
  beforeEach(() => push.mockReset());
  const tap = (props: Partial<Parameters<typeof CallButton>[0]> = {}) => {
    render(<CallButton id={7} name="Minta Kft." phone="+36 30 000 0001" primary {...props} />);
    fireEvent.click(screen.getByRole("link"));
  };

  it("dials and opens the lead where the call is logged", () => {
    tap();
    expect(screen.getByRole("link")).toHaveAttribute("href", "tel:+36300000001");
    expect(push).toHaveBeenCalledWith("/leads/7?mode=call");
  });
  it("keeps a query that is already there", () => {
    tap({ href: "/leads/7?from=ma" });
    expect(push).toHaveBeenCalledWith("/leads/7?from=ma&mode=call");
  });
  it("leaves the address of another page alone", () => {
    tap({ href: "/companies/3" });
    expect(push).toHaveBeenCalledWith("/companies/3");
  });
  it("onDial stays on the page", () => {
    const onDial = vi.fn();
    tap({ onDial });
    expect(onDial).toHaveBeenCalledOnce();
    expect(push).not.toHaveBeenCalled();
  });
  it("without a number it opens the page and dials nothing", () => {
    tap({ phone: null, href: "/leads/7?from=ma" });
    expect(screen.getByRole("link")).toHaveAttribute("href", "/leads/7?from=ma");
    expect(push).not.toHaveBeenCalled();
  });
});
