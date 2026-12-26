import { useState } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "./dialog";

function Ask({ from }: { from: (open: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {from(() => setOpen(true))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>New thing</DialogTitle>
          <input aria-label="Name" autoFocus />
        </DialogContent>
      </Dialog>
    </>
  );
}

it("Escape gives the focus back to the button that opened it, also when a field took the focus by itself", async () => {
  const user = userEvent.setup();
  render(<Ask from={(open) => <button onClick={open}>New</button>} />);
  screen.getByRole("button", { name: "New" }).focus();
  for (let i = 0; i < 2; i++) {
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "New" })).toHaveFocus());
  }
});

it("opened from a menu that is gone by then, the focus goes to the button of that menu", async () => {
  const user = userEvent.setup();
  function Menu({ open }: { open: () => void }) {
    const [shown, setShown] = useState(true);
    return <><button aria-controls="m">More</button>{shown && <div role="menu" id="m"><button role="menuitem" onClick={() => { setShown(false); open(); }}>Edit</button></div>}</>;
  }
  render(<Ask from={(open) => <Menu open={open} />} />);
  screen.getByRole("menuitem").focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.getByLabelText("Name")).toHaveFocus());
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("button", { name: "More" })).toHaveFocus());
});
