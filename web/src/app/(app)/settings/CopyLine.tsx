"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import s from "./settings.module.css";

/** A long value to paste elsewhere. It wraps, so the button beside it stays on the screen. */
export function CopyLine({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { setCopied(false); }
  }
  return (
    <span className={s.copyLine}>
      <code className={s.code}>{value}</code>
      <button type="button" className="btn sm" onClick={copy} aria-label={label}>{copied ? <Check aria-hidden /> : <Copy aria-hidden />}<span aria-live="polite">{copied ? "Copied" : "Copy"}</span></button>
    </span>
  );
}
