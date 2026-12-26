"use client";

import { useEffect, useRef } from "react";
import s from "@/components/customer/form.module.css";
import { Section } from "@/components/frame/Section";
import { AcceptForm } from "../AcceptForm";
import { OfferForm } from "../OfferForm";
import { CallMode } from "./CallMode";
import type { LeadState } from "./useLead";
import { offerLabel, type DealFacts } from "@/lib/leads/next-move";
import type { Lead } from "./lead-types";

/** Which form is open: only one at a time, on top of the main column. */
export const openForm = (x: LeadState, deal: DealFacts, closed: boolean) => (closed ? null : x.calling ? "call" as const : x.accepting && deal.outs.length > 0 ? "accept" as const : x.offering ? "offer" as const : null);

export function LeadForms({ x, form, lead, deal, guide }: { x: LeadState; form: "call" | "accept" | "offer"; lead: Lead; deal: DealFacts; guide: React.ReactNode }) {
  // On a phone the band fills the screen, so what was asked for opens out of sight.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (window.matchMedia?.("(max-width: 1023px)").matches) top.current?.scrollIntoView({ block: "start" }); }, [form]);
  return (
    <div ref={top} className={s.top}>
      {form === "call" ? (
        <Section title={x.calling === "log" ? "Log a call" : "Call"}>
          <CallMode guide={x.calling === "call" && guide} stage={x.status} accepts={deal.out && offerLabel(deal.out)} note={x.callNote} pending={x.savingCall} onNote={x.setCallNote} onAnswer={x.answer} onCancel={() => x.setMode(null)} />
        </Section>
      ) : form === "accept" ? (
        <Section title="They accepted">
          <AcceptForm offers={deal.outs} via={x.accepting!.via} note={x.accepting!.note} pending={x.moving} onSave={x.accept} onCancel={() => { x.say(null); x.setAccepting(null); }} />
        </Section>
      ) : (
        <Section title={x.offering === "demo" ? "Offer a demo" : "Create an offer"}>
          <OfferForm leadId={lead.id} offerType={lead.offerType ?? null} demo={x.offering === "demo"} needsCompany={lead.companyId == null && !lead.contact?.person} onCancel={() => x.setOffering(null)} onDone={() => { x.setOffering(null); x.refresh(); }} />
        </Section>
      )}
    </div>
  );
}
