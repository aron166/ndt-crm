import type { ReplyType } from "./campaign";

export const REPLY_TYPE_LABEL: Record<ReplyType | "unknown", string> = {
  interested: "Interested",
  question: "Asks a question",
  forwarded: "Forwarded it",
  not_now: "Not now",
  no: "Does not want it",
  unsubscribed: "Unsubscribed",
  auto_reply: "Automatic reply",
  unknown: "Not given",
};
