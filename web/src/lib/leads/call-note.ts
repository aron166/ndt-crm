// The board and the drive list hand their note over in the same slot: { note, at }.
const MAX_AGE = 12 * 60 * 60_000;
const slot = (leadId: number) => `callNote:${leadId}`;

export function readCallNote(leadId: number): string {
  try {
    const v = JSON.parse(sessionStorage.getItem(slot(leadId)) ?? "null") as { note?: string; at?: number } | null;
    return v?.note && typeof v.at === "number" && Date.now() - v.at < MAX_AGE ? v.note : "";
  } catch { return ""; /* storage blocked or unreadable */ }
}

export function writeCallNote(leadId: number, note: string): void {
  try {
    if (note.trim()) sessionStorage.setItem(slot(leadId), JSON.stringify({ note, at: Date.now() }));
    else sessionStorage.removeItem(slot(leadId));
  } catch { /* storage blocked */ }
}
