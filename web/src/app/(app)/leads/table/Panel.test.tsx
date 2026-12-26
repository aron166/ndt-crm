import { act, fireEvent, render, screen } from "@testing-library/react";
import Link from "next/link";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
import { Panel } from "./Panel";

const page = (lead: number | null) => (
  <main>
    <table><tbody><tr><td><Link href="/leads?q=a%26b&lead=7">Minta Kft.</Link></td></tr></tbody></table>
    <Panel lead={lead} row={`/leads?q=a%26b&lead=${lead}`} close="/leads?q=a%26b">{lead && <><button>Inside</button><input aria-label="Note" /></>}</Panel>
  </main>
);
const scrollTo = vi.fn((_x: number, y: number) => { Object.defineProperty(window, "scrollY", { value: y, configurable: true }); });
const at = (y: number) => { scrollTo(0, y); fireEvent.scroll(window); };

beforeEach(() => { push.mockReset(); vi.stubGlobal("scrollTo", scrollTo); vi.stubGlobal("matchMedia", () => ({ matches: true })); at(0); scrollTo.mockClear(); });
afterEach(() => vi.unstubAllGlobals());

it("the list gets its place and the row its focus back, however far the pane was scrolled", () => {
  const { rerender } = render(page(null));
  at(900);
  rerender(page(7));
  expect(scrollTo).toHaveBeenLastCalledWith(0, 0); // the pane starts at its top
  expect(document.activeElement).toBe(screen.getByRole("complementary", { name: "Selected opportunity" }));
  at(340);
  rerender(page(null));
  expect(scrollTo).toHaveBeenLastCalledWith(0, 900);
  expect(document.activeElement).toBe(screen.getByRole("link", { name: "Minta Kft." }));
});
it("the focus somebody has elsewhere stays there", () => {
  const { rerender } = render(page(7));
  act(() => screen.getByRole("link").focus());
  rerender(page(8));
  act(() => screen.getByRole("link").focus());
  rerender(page(null));
  expect(document.activeElement).toBe(screen.getByRole("link"));
});
it("Escape closes it, but not out of a field, out of a window, or when something nearer took it", () => {
  render(page(7));
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
  const taken = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  taken.preventDefault();
  document.body.dispatchEvent(taken);
  const box = document.body.appendChild(Object.assign(document.createElement("div"), { role: "dialog" }));
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(push).not.toHaveBeenCalled();
  box.remove();
  fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
  expect(push).toHaveBeenCalledWith("/leads?q=a%26b", { scroll: false });
});
