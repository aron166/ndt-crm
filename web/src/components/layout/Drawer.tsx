"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { Menu, type MenuProps } from "./Menu";
import s from "./drawer.module.css";

/** Phone and tablet: the whole menu from the left. A native dialog holds the focus, closes on Escape and gives the focus back. */
export function Drawer({ open, onClose, ...menu }: MenuProps & { open: boolean; onClose: () => void }) {
  const el = useRef<HTMLDialogElement>(null);
  const path = usePathname(), from = useRef(path);
  useEffect(() => {
    if (open) el.current?.showModal();
    else el.current?.close();
  }, [open]);
  // A link in the menu has done its work once its page is there.
  useEffect(() => {
    if (from.current !== path) onClose();
    from.current = path;
  }, [path, onClose]);
  return (
    <dialog ref={el} className={s.drawer} aria-label="Menu" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {open && (
        <div className={s.panel} onClick={(e) => { if ((e.target as Element).closest("a")) onClose(); }}>
          <button type="button" className={s.close} onClick={onClose} aria-label="Close the menu"><X size={20} aria-hidden /></button>
          <Menu {...menu} />
        </div>
      )}
    </dialog>
  );
}
