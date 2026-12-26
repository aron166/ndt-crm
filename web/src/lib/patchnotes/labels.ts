// What's new copy. No emojis, no dash glyphs (portfolio style law).
export const PATCH_UI = {
  backlog: "Backlog",
  decisionAron: "Áron decides",
  testOk: "Test OK",
  bug: "Bug",
  notYet: "Not yet",
  noToken:
    "No GitHub token set (GITHUB_TOKEN). Ask Áron to set it on Vercel: fine grained token, Pull requests: read, Issues: read, Metadata: read, on the five repositories.",
  noMerged: "No merged PRs.",
  errors: "Could not read",
  saveFailed: "Could not save, try again.",
  openIssue: "Open issue",
  merged: (week: number, month: number) => `${week} in 7 days, ${month} in 28`,
  progress: (ok: number, total: number, bug: number) => `${ok}/${total} OK, ${bug} ${bug === 1 ? "bug" : "bugs"}`,
} as const;
