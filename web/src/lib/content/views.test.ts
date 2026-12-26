import { describe, expect, it } from "vitest";
import type { InboxRow, InboxSections } from "./queries";
import { contentHref, inColumns, shownRows, verdictWords, waitingWords } from "./views";

const row = (id: number, status: string, over: Partial<InboxRow> = {}): InboxRow => ({
  id, title: `Item ${id}`, category: "email", format: null, purpose: null, status, campaign: null, versionNumber: 1, waitingSince: null,
  overdue: false, needsHumanAsset: false, openChecks: 0, bouncedByRule: false, wasLive: false, selfScore: null, verdicts: [], hasLive: false, ...over,
});
const sections = (over: Partial<InboxSections>): InboxSections => ({ mine: [], otherReviewer: [], aiWorking: [], changesRequested: [], live: [], reviewers: [], isReviewer: true, hasMore: false, page: 1, ...over });

describe("shownRows", () => {
  const bounced = row(3, "rewrite_requested");
  const x = sections({ mine: [row(1, "in_review"), bounced], otherReviewer: [row(2, "in_review")], changesRequested: [bounced, row(4, "changes_requested")], live: [row(5, "live")] });
  it("for me: only what waits for me", () => expect(shownRows(x, true).map((r) => r.id)).toEqual([1, 3]));
  it("all: every item once, also one that stands in two parts", () => expect(shownRows(x, false).map((r) => r.id)).toEqual([1, 3, 2, 4, 5]));
});

describe("inColumns", () => {
  it("puts both kinds of send back in one column and leaves archived out", () => {
    const cols = inColumns([row(1, "draft"), row(2, "rewrite_requested"), row(3, "changes_requested"), row(4, "archived"), row(5, "live")]);
    expect(cols.map((c) => [c.key, c.rows.map((r) => r.id)])).toEqual([["draft", [1]], ["in_review", []], ["changes", [2, 3]], ["ai_working", []], ["live", [5]]]);
  });
});

describe("words", () => {
  it("says who said what", () => {
    expect(verdictWords([{ reviewerId: 1, reviewerName: "Minta Anna", verdict: "approve" }, { reviewerId: 2, reviewerName: "Minta Béla", verdict: null }])).toBe("Anna approved, Béla not yet");
    expect(verdictWords([])).toBe("");
  });
  it("counts whole days", () => {
    const now = new Date("2026-11-10T12:00:00Z");
    expect(waitingWords("2026-11-06T12:00:00Z", now)).toBe("4 days");
    expect(waitingWords("2026-11-09T12:00:00Z", now)).toBe("1 day");
    expect(waitingWords("2026-11-10T08:00:00Z", now)).toBe("today");
    expect(waitingWords(null, now)).toBe("");
  });
});

describe("contentHref", () => {
  it("keeps the filters, drops empty ones and goes back to page 1", () => {
    expect(contentHref("/marketing", { category: "email", view: "list", page: "3" }, { status: "live", category: "" })).toBe("/marketing?view=list&status=live");
    expect(contentHref("/marketing", { category: "email" }, { page: "2" })).toBe("/marketing?category=email&page=2");
    expect(contentHref("/marketing", {}, {})).toBe("/marketing");
  });
});
