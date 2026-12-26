"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { telHref } from "@/lib/phone";

/** Dials. The page behind the dialler opens too; for an opportunity that is call mode, where the result is written down. */
export function Dial({ phone, name, href, className, children }: { phone: string; name: string; href: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  return (
    // No preventDefault: the tel: link must still fire.
    <a href={telHref(phone) ?? href} className={className} aria-label={`Call ${name}, ${phone}`}
      onClick={(e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey) router.push(callMode(href)); }}>
      {children}
    </a>
  );
}

const callMode = (href: string) => (href.startsWith("/leads/") ? `${href}${href.includes("?") ? "&" : "?"}mode=call` : href);
