"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone } from "lucide-react";
import { telHref } from "@/lib/phone";
import s from "./queue.module.css";

/** `href`: the page that opens behind the dialler. Default: the lead page. */
export function CallButton({ id, name, phone, primary, href = `/leads/${id}` }: {
  id: number; name: string; phone: string | null; primary: boolean; href?: string;
}) {
  const router = useRouter();
  const tel = telHref(phone);
  if (!tel) {
    // PROPOSAL copy
    return <Link href={href} aria-label={`Megnyitás: ${name}`} className={s.btn}>Megnyitás</Link>;
  }
  return (
    // No preventDefault: the tel: link must still fire; the push opens the page behind the dialler.
    <a
      href={tel}
      aria-label={`Hívás: ${name}`} // PROPOSAL copy
      className={`${s.btn} ${primary ? s.btnPrimary : ""}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        router.push(href);
      }}
    >
      <Phone size={16} aria-hidden /> Hívás {/* PROPOSAL copy */}
    </a>
  );
}
