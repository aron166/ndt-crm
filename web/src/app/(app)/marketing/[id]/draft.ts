import type { Upload } from "./use-uploads";

/** What is being written in the editor, kept in this tab: a reload, a link or a phone that drops the page takes none of it away. */
export interface Draft {
  /** The version the writing started from. */
  baseId: number;
  body: string;
  note: string;
  /** Files of that version that stay; null: all of them. */
  keep: number[] | null;
  links: { url: string; caption: string }[];
  uploads: Upload[];
}
const slot = (itemId: number) => `contentDraft:${itemId}`;

export function readDraft(itemId: number): Draft | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(slot(itemId)) ?? "null") as Partial<Draft> | null;
    if (typeof v?.body !== "string" || typeof v.baseId !== "number") return null;
    return { baseId: v.baseId, body: v.body, note: v.note ?? "", keep: v.keep ?? null, links: v.links ?? [], uploads: v.uploads ?? [] };
  } catch { return null; /* storage blocked or unreadable */ }
}

export function writeDraft(itemId: number, draft: Draft) {
  try { sessionStorage.setItem(slot(itemId), JSON.stringify(draft)); } catch { /* storage blocked */ }
}

export function clearDraft(itemId: number) {
  try { sessionStorage.removeItem(slot(itemId)); } catch { /* storage blocked */ }
}
