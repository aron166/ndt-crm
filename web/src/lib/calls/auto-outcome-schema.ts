import { z } from "zod";
import { CALL_OUTCOMES, type CallOutcomeKey } from "@/lib/leads/outcomes";
import { answersRecordSchema } from "@/lib/leads/qualification";

// A machine parse never decides that they want an offer or accepted one: both move the sale, so a person taps them.
const CALL_OUTCOME_KEYS = CALL_OUTCOMES.map((o) => o.key).filter((k) => k !== "wants_offer" && k !== "offer_accepted") as [CallOutcomeKey, ...CallOutcomeKey[]];

/** What the skill posts back. snake_case on the wire, like the other ingestion routes. */
export const parsedCallSchema = z.object({
  outcome: z.enum(CALL_OUTCOME_KEYS),
  /** The parse's own 0..1 judgement. Required — an unscored parse is never applied. */
  confidence: z.number().min(0).max(1),
  /** The note that becomes Interaction.notes. Every outcome requires one (callOutcomeSchema). */
  note: z.string().trim().min(1).max(8000),
  /** Qualification answers the transcript happened to contain, slug → answer. */
  answers: answersRecordSchema.optional(),
  /** ISO datetime — only meaningful for callback_requested. */
  callback_at: z.string().datetime().optional(),
  /** Read for the suggestion only: these outcomes are never auto-applied. */
  demo_with: z.enum(["aron", "peter"]).optional(),
  booking_at: z.string().datetime().optional(),
  lost_reason: z.string().trim().max(500).optional(),
});
export type ParsedCall = z.infer<typeof parsedCallSchema>;
