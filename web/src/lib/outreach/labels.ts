import type { ReplyType } from "./campaign";

export const REPLY_TYPE_LABEL: Record<ReplyType | "unknown", string> = {
  interested: "Interested",
  question: "Asks a question",
  forwarded: "Forwarded it",
  not_now: "Most nem",
  no: "Does not want it",
  unsubscribed: "Leiratkozott",
  auto_reply: "Automatic reply",
  unknown: "Nincs megadva",
};
