import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions/content", () => ({ archiveContentBulk: vi.fn(), checkContentDeletable: vi.fn(), deleteContent: vi.fn(), restoreContentBulk: vi.fn() }));
import type { InboxRow } from "@/lib/content/queries";
import { ContentBoard } from "./ContentBoard";
import { ContentList } from "./ContentList";

const row = (id: number): InboxRow => ({
  id, title: `Text ${id}`, category: "email", format: null, purpose: null, status: "in_review", campaign: null, versionNumber: 1, waitingSince: null, overdue: false,
  needsHumanAsset: false, openChecks: 0, bouncedByRule: false, wasLive: false, selfScore: null, verdicts: [], hasLive: false,
});
const pick = (id: number) => fireEvent.click(screen.getByRole("checkbox", { name: `Pick Text ${id}` }));
const bar = () => screen.queryByRole("group", { name: "Picked items" });

// Delete is for good and its question shows only a number: what is ticked must be what can be seen.
describe.each<[string, (rows: InboxRow[]) => ReactNode]>([
  ["the list", (rows) => <ContentList rows={rows} grouped={false} empty="Nothing" />],
  ["the list in groups", (rows) => <ContentList rows={rows} grouped empty="Nothing" />],
  ["the board", (rows) => <ContentBoard rows={rows} />],
])("ticked items in %s", (_, show) => {
  it("are let go when another page or filter comes, and do not come back with the page", () => {
    const { rerender } = render(show([row(1), row(2)]));
    pick(1); pick(2);
    expect(bar()?.textContent).toContain("2 selected");
    rerender(show([row(3), row(4)]));
    expect(bar()).toBeNull();
    pick(3);
    expect(bar()?.textContent).toContain("1 selected");
    rerender(show([row(1), row(2)]));
    expect(bar()).toBeNull();
  });
  it("stay when the same page is read again, without the one that is gone", () => {
    const { rerender } = render(show([row(1), row(2), row(3)]));
    pick(1); pick(2);
    rerender(show([row(2), row(3)]));
    expect(bar()?.textContent).toContain("1 selected");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Pick Text 2" }).checked).toBe(true);
  });
});
