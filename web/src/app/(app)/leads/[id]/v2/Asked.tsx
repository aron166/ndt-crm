"use client";

import { useState } from "react";
import { Section } from "@/components/frame/Section";
import s from "./asked.module.css";

/** What the customer asked, in their own words. Long messages open on a tap. */
export function Asked({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 280 || text.split("\n").length > 4;
  return (
    <Section title="What they asked" action={long && <button type="button" className="btn-text" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "Full message"}</button>}>
      <p className={s.text} data-cut={(long && !open) || undefined}>{text}</p>
    </Section>
  );
}
