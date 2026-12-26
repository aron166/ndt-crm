import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InPage } from "./InPage";

afterEach(cleanup);

/** A page with one form in it. `swap`: the button that opens it is another element afterwards, as in a page header. */
function Page({ field = true, busy, keeps, swap }: { field?: boolean; busy?: boolean; keeps?: boolean; swap?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <main id="main" tabIndex={-1}>
      {!(open && swap) && <button type="button" onClick={() => setOpen(true)}>Invoice sent</button>}
      {open && (
        <InPage label="Invoice sent" busy={busy} keeps={keeps} onClose={() => setOpen(false)}>
          {field ? <input aria-label="Number" autoFocus /> : <p>480,000 Ft</p>}
          <button type="button" data-close onClick={() => setOpen(false)}>Cancel</button>
        </InPage>
      )}
    </main>
  );
}
const opener = () => screen.getByRole("button", { name: "Invoice sent" });
const start = (p: Parameters<typeof Page>[0] = {}) => { render(<Page {...p} />); opener().focus(); fireEvent.click(opener()); };
const box = () => screen.queryByRole("group", { name: "Invoice sent" });
const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

it("the focus is in the form when it opens: on its first field, or on the form itself", () => {
  start();
  expect(document.activeElement).toBe(screen.getByLabelText("Number"));
  cleanup();
  start({ field: false });
  expect(document.activeElement).toBe(box());
});

it.each([false, true])("closed, the focus is on the button that opened it (a new element of the same name: %s)", (swap) => {
  start({ swap });
  screen.getByRole("button", { name: "Cancel" }).focus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(opener());
});

it("the button is gone for good: the page has the focus, not nothing", () => {
  const { rerender } = render(<main id="main" tabIndex={-1}><InPage key="a" label="x" onClose={() => {}}><p>x</p></InPage></main>);
  rerender(<main id="main" tabIndex={-1} />);
  expect(document.activeElement).toBe(document.getElementById("main"));
});

it("who went on to another place is left there", () => {
  start();
  const other = document.body.appendChild(document.createElement("button"));
  other.focus();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(other);
  other.remove();
});

it("Escape closes it, and nothing behind it hears the key", () => {
  const behind = vi.fn();
  start();
  window.addEventListener("keydown", behind);
  escape();
  window.removeEventListener("keydown", behind);
  expect(box()).toBeNull();
  expect(document.activeElement).toBe(opener());
  expect(behind).not.toHaveBeenCalled();
});

it("Escape never throws away typed words: it goes to Cancel", () => {
  start();
  fireEvent.input(screen.getByLabelText("Number"), { target: { value: "E-12" } });
  escape();
  expect(screen.getByLabelText<HTMLInputElement>("Number").value).toBe("E-12");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
});

it("words that are kept elsewhere do not hold it open; a save on its way does", () => {
  start({ keeps: true });
  fireEvent.input(screen.getByLabelText("Number"), { target: { value: "E-12" } });
  escape();
  expect(box()).toBeNull();
  cleanup();
  start({ busy: true });
  escape();
  expect(box()).toBeTruthy();
});
