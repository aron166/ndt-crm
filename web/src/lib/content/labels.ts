import type { ContentCategory, Verdict } from "./types";
import { MAX_STEP } from "@/lib/outreach/steps";

// The interface is English. The *_HU exports are what the daily digest mail and the
// assistant's AI prompts say, and stay Hungarian.

export const CATEGORY_LABEL: Record<ContentCategory, string> = {
  script: "Script",
  email: "Email",
  ad: "Ad",
  lead_magnet: "Lead magnet",
  landing: "Landing page",
  video: "Video",
  image: "Image",
  decision: "Decision",
  other: "Other",
};

export const CATEGORY_LABEL_HU: Record<ContentCategory, string> = {
  script: "Szkript",
  email: "E-mail",
  ad: "Hirdetés",
  lead_magnet: "Lead magnet",
  landing: "Landing oldal",
  video: "Videó",
  image: "Kép",
  decision: "Döntés",
  other: "Egyéb",
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  approve: "Approved",
  changes: "Asked for changes",
  rewrite: "Asked for a rewrite",
};

/** The three buttons (spec §4). */
export const VERDICT_ACTION: Record<Verdict, string> = {
  approve: "Approve",
  changes: "Request changes",
  rewrite: "Rewrite",
};

export const VERDICT_ACTION_HU: Record<Verdict, string> = {
  approve: "Jóváhagyom",
  changes: "Javítást kérek",
  rewrite: "Írja újra",
};

export const AUTHOR_LABEL: Record<string, string> = {
  ai: "AI",
  user: "Manual edit",
  import: "Imported",
};

/** Words the digest mail and the AI prompts use. */
export const UI_HU = {
  columnDraft: "Vázlat",
  columnInReview: "Bírálatra vár",
  columnChanges: "Javítás kell",
  columnAiWorking: "AI írja",
  columnLive: "Élő",
  columnInCampaign: "Kampányban",
  checkStateOpen: "Nyitott",
  checkStateResolved: "Megválaszolva",
  checkStateWaived: "Félretéve",
  digestDecisions: (n: number) => `${n} megválaszolatlan kérdés vár Önre.`,
};

export const UI = {
  nothingForYou: "Nothing to review.",
  notReviewer: "You are not a reviewer, so this is read only.",
  noReviewers: "No reviewers set, so nothing can go live.",
  version: (n: number) => `Version ${n}`,
  notYetReviewed: "Not reviewed yet",
  edit: "Edit",
  saveAsVersion: "Save as new version",
  resetWarning: "Saving removes both approvals and sends the item back to review.",
  cancel: "Cancel",
  commentLabel: "What should change?",
  commentRequired: "Say briefly what needs to change.",
  changeNote: "What did you change? (optional)",
  versions: "Versions",
  hideDiff: "Hide changes",
  comments: "Comments",
  files: "Files",
  addFile: "Add file",
  addLink: "Add link",
  removeFile: "Remove",
  copyText: "Copy text",
  copied: "Copied",
  download: "Download",
  archive: "Archive",
  aiBusy: "AI is rewriting this item. If you edit it now, your version is kept.",
  needsHumanAsset: "This item needs a person's work (image or video).",
  reviewers: "Reviewers",
  saveReviewers: "Save reviewers",
  // Board, list, bulk actions.
  boardView: "Board",
  listView: "List",
  emptyColumn: "Nothing here.",
  dragNotAllowed: "Cannot drop here: going live takes two approvals.",
  selectAll: "Select all",
  selectedCount: (n: number) => `${n} selected`,
  clearSelection: "Clear selection",
  archiveSelected: "Archive",
  deleteSelected: "Delete permanently",
  deleteConfirm: (n: number) => `Delete permanently? ${n} ${n === 1 ? "item and its" : "items and their"} uploaded files are removed. This cannot be undone.`,
  deleteBlocked: "Was live before, so it can only be archived.",
  undo: "Undo",
  archivedToast: (n: number) => `${n} ${n === 1 ? "item" : "items"} archived`,
  deletedToast: (n: number) => `${n} ${n === 1 ? "item" : "items"} deleted`,
  restoredToast: (n: number) => `${n} ${n === 1 ? "item" : "items"} restored`,
  // ⚠ checklist
  checks: "Open questions",
  checksOpen: (n: number) => `${n} open ${n === 1 ? "question" : "questions"}`,
  checkBlocksLive: "An open question blocks going live. Answer it, or set it aside with a reason.",
  checkStateOpen: "Open",
  checkStateResolved: "Answered",
  checkStateWaived: "Set aside",
  checkResolve: "Answer",
  checkWaive: "Set aside",
  checkReopen: "Reopen",
  checkAnswer: "Answer",
  checkWaiveReason: "Why is this not needed?",
  checkAddPlaceholder: "What needs clearing up?",
  checkFor: "Who for",
  checkForAron: "Áron",
  checkForPeter: "Péter",
  checkForEither: "Either",
  approvalsTwo: "Two reviewers needed",
  approvalsOne: "One reviewer is enough",
  approvalsBlocked: "Two reviewers needed but only one is set, so this cannot go live.",
  approvalsCount: (n: number, required: number) => `${n} / ${required} approvals`,
  approvalsSettings: "How many approvals?",
  approvalsWarning: "Setting a customer facing category to one reviewer removes the second pair of eyes.",
  saveApprovals: "Save",
  ruleViolations: "The saved version breaks a rule, so it went back to the AI queue:",
  selfScore: (pct: number) => `Agent confidence: ${pct}%`,
  reasonLabel: "Why are you sending it back?",
  reasonPick: "Pick a reason",
  // The campaign step an email fills.
  outreachSlotCampaign: "Campaign",
  outreachSlotStep: "Touch number",
  outreachSlotSave: "Set",
  outreachSlotClear: "Clear",
  outreachSlotInvalid: `Enter a campaign and a touch number from 1 to ${MAX_STEP}.`,

  // Decisions: the open questions of every item.
  decisionsEmpty: "No open questions.",
  decisionsGroupAron: "Waiting for Áron",
  decisionsGroupPeter: "Waiting for Péter",
  decisionsGroupEither: "Waiting for either of you",
  decisionsWaited: (n: number) => (n === 0 ? "Added today" : `Waiting ${n} ${n === 1 ? "day" : "days"}`),
  decisionsAnswerPlaceholder: "Type the answer",
  decisionsTruncated: "More than 200 open questions. Showing the oldest 200.",
  // Provenance label for a rule-sourced check. Rule checks no longer appear in
  // the Döntések queue (they leave nobody to answer them — see queries.ts
  // openDecisionsWhere), but SOURCE_LABEL keeps this as a defensive fallback.
  decisionsFromRule: "Automatic rule",
  decisionsFromDecision: "Decision question",
  decisionsFromImport: "Imported question",
  decisionsFromManual: "Manual question",
  // Board: an item the RULE engine bounced, not a person.
  bouncedByRule: "Sent back by a rule",
};
