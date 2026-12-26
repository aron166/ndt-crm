// Marketing module — app-level enums + display labels. The codebase stores
// these as plain strings (no Prisma enums); these arrays are the single source
// of truth for validation (Zod) and display (UI). Keep DB strings and these in
// sync.

export const CONTENT_CHANNELS = [
  "linkedin_personal",
  "linkedin_company",
  "facebook",
  "blog",
  "email",
  "other",
] as const;
export type ContentChannel = (typeof CONTENT_CHANNELS)[number];

export const CONTENT_TYPES = [
  "post",
  "article",
  "email",
  "video_script",
  "other",
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

// Statuses now belong to the content approval pipeline (lib/content/types.ts).
export { CONTENT_STATUSES, type ContentStatus } from "@/lib/content/types";
import type { ContentStatus } from "@/lib/content/types";

export const ASSET_KINDS = ["image", "video", "file", "link"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

// ── Display labels ────────────────────────────────────────────
export const CHANNEL_LABELS: Record<ContentChannel, string> = {
  linkedin_personal: "LinkedIn (personal)",
  linkedin_company: "LinkedIn (company)",
  facebook: "Facebook",
  blog: "Blog",
  email: "Email",
  other: "Other",
};

export const STATUS_LABELS: Record<ContentStatus, string> = {
  draft: "Draft",
  in_review: "Waiting for review",
  changes_requested: "Changes requested",
  rewrite_requested: "Rewrite requested",
  ai_working: "AI is working on it",
  live: "Live",
  archived: "Archived",
};

// What the assistant's AI prompt says.
export const STATUS_LABELS_HU: Record<ContentStatus, string> = {
  draft: "Piszkozat",
  in_review: "Bírálatra vár",
  changes_requested: "Javítást kértek",
  rewrite_requested: "Újraírást kértek",
  ai_working: "Az AI dolgozik rajta",
  live: "Élő",
  archived: "Archiválva",
};
