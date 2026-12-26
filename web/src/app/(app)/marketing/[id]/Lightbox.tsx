"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import s from "./review.module.css";

/** A picture over the whole window. Esc, the button or a click beside it closes it. */
export function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className={s.lightbox} aria-label={alt || "Picture"} onClose={onClose} onClick={() => box.current?.close()}>
      <button type="button" className="btn icon" aria-label="Close"><X aria-hidden /></button>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed addresses, any size */}
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
    </dialog>
  );
}
