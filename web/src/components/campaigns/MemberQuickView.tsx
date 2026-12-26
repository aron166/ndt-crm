"use client";
// Prospect quick view: a side sheet over the member list. Read only (the
// action writes nothing). Built on the native modal <dialog>: focus moves in, Esc closes, the page
// behind is inert, focus returns to the row. One primary action: open the company.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import f from "@/components/frame/form.module.css";
import { memberQuickViewAction } from "@/app/actions/campaign-hub";
import type { QuickView } from "@/lib/campaigns/preview";
import { en } from "@/lib/en";
import { MemberFacts } from "./MemberFacts";
import s from "./quick-view.module.css";

export function MemberQuickView({ slug, memberId, onClose }: { slug: string; memberId: number | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Keyed by member id: a result for another row is never shown, and no state is reset inside the effect.
  const [res, setRes] = useState<{ id: number; view?: QuickView; error?: string } | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (memberId == null) {
      if (!d.open) return;
      if (typeof d.close === "function") d.close();
      else d.removeAttribute("open");
      return;
    }
    if (!d.open) {
      if (typeof d.showModal === "function") d.showModal();
      else d.setAttribute("open", "");
    }
    let live = true;
    memberQuickViewAction(slug, memberId)
      .then((r) => { if (live) setRes("error" in r ? { id: memberId, error: r.error } : { id: memberId, view: r.view }); })
      .catch(() => { if (live) setRes({ id: memberId, error: "Network error, try again" }); });
    return () => { live = false; };
  }, [slug, memberId]);

  const mine = res && res.id === memberId ? res : null;
  const view = mine?.view ?? null;
  const error = mine?.error ?? null;
  const v = view;
  const sub = v ? [v.member.segmentLabel ? `${v.member.segment}: ${en(v.member.segmentLabel)}` : "segment unknown", v.member.lane, v.member.city, v.member.tier ? `tier ${v.member.tier}` : null].filter(Boolean).join(", ") : "";
  return (
    <dialog ref={ref} className={s.sheet} aria-labelledby="qv-title" aria-describedby={v ? "qv-sub" : undefined} onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) ref.current?.close(); }}>
      {/* Fills the sheet, so only a click on the backdrop has the dialog itself as its target (Vanda PR 195, note 7). */}
      <div className={s.inner}>
      <div className={s.head}>
        <div>
          <h2 id="qv-title">{v ? v.company.name : "Member"}</h2>
          {v && <div id="qv-sub" className={f.muted}>{sub}</div>}
        </div>
        <button type="button" className="btn ghost icon" onClick={() => ref.current?.close()} aria-label="Close"><X aria-hidden /></button>
      </div>
      <div className={s.body} aria-busy={!v && !error}>
        {error && <p className={f.error} role="alert">{error}</p>}
        {!v && !error && <p className={f.muted} role="status">Loading...</p>}
        {v && v.problems.length > 0 && (
          <ul className={s.warn} aria-label="What is missing">
            {v.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
        {v && <MemberFacts v={v} slug={slug} />}
      </div>
      {v && (
        <div className={s.foot}>
          <Link href={`/companies/${v.company.id}`} className="btn primary">Open company</Link>
          {v.history.leadId && <Link href={`/leads/${v.history.leadId}`} className="btn">Open sale</Link>}
        </div>
      )}
      </div>
    </dialog>
  );
}
