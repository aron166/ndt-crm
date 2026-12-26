"use client";

import { useEffect, useLayoutEffect, type RefObject } from "react";

/** A native <dialog> as a modal: it holds the focus, closes on Escape and gives the focus back by itself; the page behind stands still. */
export function useModal(el: RefObject<HTMLDialogElement | null>, open: boolean) {
  useEffect(() => {
    if (open) el.current?.showModal();
    else el.current?.close();
  }, [el, open]);
  // Before paint and before any other dialog looks at the page: one that opens as this one closes must not take our lock for the page's own style.
  useLayoutEffect(() => {
    if (!open) return;
    const { style, clientWidth } = document.documentElement;
    if (innerWidth > clientWidth) style.scrollbarGutter = "stable";
    style.overflow = "hidden";
    return () => { style.overflow = ""; style.scrollbarGutter = ""; };
  }, [open]);
}
