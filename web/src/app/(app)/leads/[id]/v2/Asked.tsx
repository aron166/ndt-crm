"use client";

import { useState } from "react";
import s from "./lead2.module.css";

/** What the customer asked, in their own words. Long messages open on a tap. */
export function Asked({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 160 || text.split("\n").length > 3;
  return (
    <div>
      <p className={`${s.asked} ${long && !open ? s.clamp3 : ""}`}>{`\u201E${text}\u201D`}</p>
      {/* PROPOSAL copy */}
      {long && <button type="button" className={s.linkBtn} onClick={() => setOpen(!open)}>{open ? "Kevesebb" : "Teljes üzenet"}</button>}
    </div>
  );
}
