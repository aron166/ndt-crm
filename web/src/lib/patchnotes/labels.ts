// What's new copy. No emojis, no dash glyphs (portfolio style law).
export const PATCH_UI = {
  backlog: "Backlog",
  decisionAron: "Áron decides",
  testOk: "Test OK",
  bug: "Bug",
  notYet: "Not yet",
  notConnected: "The news is not connected yet. An admin can connect it.",
  noMerged: "Nothing was finished lately.",
  failed: "Could not load the news.",
  someFailed: "Some of the news could not be loaded.",
  saveFailed: "Could not save, try again.",
  openIssue: "Open issue",
  merged: (week: number, month: number) => `${week} in 7 days, ${month} in 28`,
  progress: (ok: number, total: number, bug: number) => `${ok}/${total} OK, ${bug} ${bug === 1 ? "bug" : "bugs"}`,
} as const;
