"use client";

import { useState, type ReactNode } from "react";
import { AuditLogEntries } from "@/components/AuditLogTab";
import { Section } from "@/components/frame/Section";

/** Who changed which field, on a tap: it is asked for once a month. */
export function Changes({ entries, children }: { entries: Parameters<typeof AuditLogEntries>[0]["entries"]; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Changes" count={entries.length || null} action={<button type="button" className="btn-text" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide" : "Show"}</button>}>
      {open && <><AuditLogEntries entries={entries} />{children}</>}
    </Section>
  );
}
