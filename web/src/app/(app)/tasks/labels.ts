export const TYPE_LABEL: Record<string, string> = {
  call: "Call", email: "Email", meeting: "Meeting", document: "Document", field_visit: "Site", internal: "Internal",
};
/** What still has to be done; the rest is over. */
export const OPEN = ["created", "not_started", "in_progress"];
export const OVER = ["done", "cancelled"];
export const isOver = (status: string) => OVER.includes(status);
export const STATUS_LABEL: Record<string, string> = { created: "To do", not_started: "To do", in_progress: "In progress", done: "Done", cancelled: "Deleted" };
export const CATEGORY_LABEL: Record<string, string> = { revenue_generating: "Brings in money", non_revenue: "Other" };
