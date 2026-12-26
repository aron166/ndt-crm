// The words of a campaign rule: when it starts, on which outcome, what it does.
import { OUTBOUND_ACTION_TYPES } from "@/lib/automations/types";

export const CAMPAIGN_TRIGGER_LABEL: Record<string, string> = {
  campaign_member_replied: "A member replied",
  campaign_member_promoted: "A member became a sale",
  campaign_call_outcome: "A call outcome was logged",
  campaign_step_completed: "An email step was sent",
};
export const REPLY_LABEL: Record<string, string> = { reply_positive: "Positive reply", reply_negative: "Negative reply" };
export const OUTCOME_LABEL: Record<string, string> = {
  no_answer: "No answer", interested: "Interested", wants: "Wants it", not_interested: "Not interested", bad_number: "Bad number",
};
export const ACTION_LABEL: Record<string, string> = {
  create_task: "Create task", change_lead_status: "Move the stage", assign_lead: "Set the owner", add_note: "Note on the company",
  send_email: "Send email (outbound)", webhook_out: "Webhook (outbound)",
};
export const SAFE = ["create_task", "change_lead_status", "assign_lead", "add_note"];
export const OUTBOUND = OUTBOUND_ACTION_TYPES;
