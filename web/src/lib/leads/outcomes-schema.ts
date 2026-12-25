import { z } from "zod";
import { BOOKING_KINDS } from "@/lib/booking/priority";
import { LOST_REASONS } from "./lifecycle";
import { CALL_OUTCOME_KEYS, CALL_TYPE_KEYS, LOST_REASON_MAX, LOST_REASON_MIN, TECHNOLOGY_WORD_MAX, isLostCallOutcome } from "./outcomes";
import { SCRIPT_KEY_MAX } from "./scripts";

// Wire/UI payload. Server-side validation: a note is ALWAYS required; a callback
// needs an explicit date+time; a booked meeting needs to say with whom.
export const callOutcomeSchema = z
  .object({
    outcome: z.enum(CALL_OUTCOME_KEYS),
    note: z.string().trim().min(1, "Megjegyzés kötelező").max(8000),
    /** ISO datetime — required when outcome = callback_requested. */
    callbackAt: z.coerce.date().optional(),
    /** Required when outcome = meeting_booked. */
    demoWith: z.enum(["aron", "peter"]).optional(),
    /** meeting_booked: when the demo/visit starts. Required for UI users only (bookingIssue). */
    bookingAt: z.coerce.date().optional(),
    /** Goes with bookingAt — the priority rung (lib/booking/priority.ts). */
    bookingKind: z.enum(BOOKING_KINDS).optional(),
    /** Required when the outcome is lost/disqualified — a short free text WHY. */
    lostReason: z.string().trim().max(LOST_REASON_MAX).optional(),
    /** Call label (CALL_TYPES); optional, never a sequence. */
    callType: z.enum(CALL_TYPE_KEYS).optional(),
    /** W2 lost reason CODE; defaults per outcome (CALL_OUTCOME_LOST_REASON). lostReason is the note. */
    lostCode: z.enum(LOST_REASONS).optional(),
    /** Optional: who the callback task is assigned to (defaults to the actor). */
    assignedToId: z.number().int().positive().optional(),
    /**
     * Which call-script variant was used (A/B). The KEY only — the definitions
     * are tenant config. Validated against the tenant's list in the service, the
     * same way a qualification slug is: an unknown key is a 400, never a silent
     * write into a statistics bucket nobody is looking at.
     */
    scriptVariant: z.string().trim().min(1).max(SCRIPT_KEY_MAX).optional(),
    /**
     * The customer's OWN word for the technology, what they called it on the
     * phone (e.g. "anyagvizsgálat", "roncsolásmentes", "falvastagságmérés").
     * Free text, deliberately NEVER validated against a known-value list. The
     * whole point is to capture wording we do not already have a slug for.
     */
    technologyWord: z.string().trim().min(1).max(TECHNOLOGY_WORD_MAX).optional(),
    /**
     * Auto-outcome provenance, written on the SAME interaction insert (trust
     * ladder, 2026-09-18). Interactions are append-only — decisions.md #2 — so
     * these can never be stamped on afterwards; they travel with the create or
     * not at all. `callId` is unique per tenant, which makes a repeated POST
     * fail INSIDE the transaction rather than after a partial write.
     */
    transcript: z.string().trim().max(100_000).optional(),
    autoConfidence: z.number().min(0).max(1).optional(),
    callId: z.string().trim().max(200).optional(),
    /** The interaction this one replaces: a correction, or a parse answering a transcript. */
    supersedesInteractionId: z.number().int().positive().optional(),
    /** The meeting task the lead page's booking drawer already created: log the call against it, create no second one. */
    existingBookingTaskId: z.number().int().positive().optional(),
    /** offer_accepted: the offer named on the button; without it the one that went out last. */
    acceptQuoteId: z.number().int().positive().nullable().optional(),
    /**
     * When the CALL happened, if that is not now. A parse of yesterday's queued
     * transcript belongs on the timeline at the time of the call, not of the
     * parse — it also feeds lastInteractionDate and the closeness score. Never
     * in the future (superRefine below).
     */
    occurredAt: z.coerce.date().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.outcome === "callback_requested") {
      if (!d.callbackAt || Number.isNaN(d.callbackAt.getTime())) {
        ctx.addIssue({ code: "custom", path: ["callbackAt"], message: "Visszahíváshoz dátum és óra kötelező" });
      }
    }
    if (d.outcome === "meeting_booked" && !d.demoWith && !d.existingBookingTaskId) {
      ctx.addIssue({ code: "custom", path: ["demoWith"], message: "Add meg, kivel lesz a demó (Áron / Péter)" });
    }
    // The booking fields come as a PAIR (a date without a rung cannot be ranked).
    // Whether they are required at all depends on WHO is calling — see
    // bookingIssue() below; the schema is shared with API callers.
    if (d.bookingAt && !d.bookingKind) {
      ctx.addIssue({ code: "custom", path: ["bookingKind"], message: "Add meg a foglalás típusát" });
    }
    if (d.bookingKind && !d.bookingAt) {
      ctx.addIssue({ code: "custom", path: ["bookingAt"], message: "Foglaláshoz dátum és óra kötelező" });
    }
    if (d.bookingAt && d.outcome !== "meeting_booked") {
      ctx.addIssue({ code: "custom", path: ["bookingAt"], message: "Foglalás csak demó-egyeztetésnél adható meg" });
    }
    if (d.occurredAt && d.occurredAt.getTime() > Date.now() + 60_000) {
      ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "A hívás időpontja nem lehet a jövőben" });
    }
    if (isLostCallOutcome(d.outcome) && (d.lostReason ?? "").length < LOST_REASON_MIN) {
      ctx.addIssue({ code: "custom", path: ["lostReason"], message: "Az elvesztés oka kötelező (min. 3 karakter)" });
    }
  });
export type CallOutcomeInput = z.infer<typeof callOutcomeSchema>;
