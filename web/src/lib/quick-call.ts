import type { logLeadCall } from "@/app/actions/leads";
import type { logPastCall } from "@/app/actions/past-calls";

/** `keepalive`: the browser finishes the request after the tab is closed, reloaded or left. A server action is lost there. */
async function post<T>(body: object): Promise<T> {
  const res = await fetch("/api/quick-call", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), keepalive: true });
  // An expired session answers with the login page: that is not JSON, so it throws and counts as not saved.
  return (await res.json()) as T;
}

export const sendLeadCall = (leadId: number, item: { outcome: string; note: string; tapId: string }) =>
  post<Awaited<ReturnType<typeof logLeadCall>>>({ kind: "lead", leadId, outcome: item.outcome, note: item.note, tapId: item.tapId });

export const sendPastCall = (input: Parameters<typeof logPastCall>[0]) => post<Awaited<ReturnType<typeof logPastCall>>>({ kind: "past", ...input });
