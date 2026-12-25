// Patchnotes copy. No emojis, no dash glyphs (portfolio style law).
export const PATCH_UI = {
  title: "Patchnotes",
  doneThisWeek: "Done this week",
  days7: "7 days",
  days28: "28 days",
  backlog: "Backlog",
  decisionAron: "Áron decides",
  testOk: "Test OK",
  bug: "Bug",
  notYet: "Not yet",
  noToken:
    "No GitHub token set (GITHUB_TOKEN). Ask Áron to set it on Vercel: fine grained token, Pull requests: read, Issues: read, Metadata: read, on the five repositories.",
  noSteps: "No manual test steps in this PR.",
  noMerged: "No merged PRs.",
  none: "None.",
  errors: "Fetch errors",
  saveFailed: "Could not save, try again.",
  openIssue: "Open issue",
  progress: (ok: number, total: number, bug: number) => `${ok}/${total} OK, ${bug} ${bug === 1 ? "bug" : "bugs"}`,
} as const;
