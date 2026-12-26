"use client";

import { useState } from "react";
import { UI } from "@/lib/content/labels";

export function CopyText({ text, what }: { text: string; /** For a screen reader, where many of these stand under each other. */ what?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* No clipboard here (permission, plain http): the text can still be selected. */ }
  }
  return <button type="button" className="btn-text" onClick={copy}>{copied ? UI.copied : UI.copyText}{what && <span className="sr-only">: {what}</span>}</button>;
}
