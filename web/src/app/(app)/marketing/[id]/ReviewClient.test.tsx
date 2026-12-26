import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const { save, restore, refresh } = vi.hoisted(() => ({ save: vi.fn(), restore: vi.fn(), refresh: vi.fn() }));
vi.mock("@/app/actions/content", () => ({ saveContentVersion: save, restoreContent: restore, archiveContent: vi.fn(), submitContentReview: vi.fn(), requestAssetUpload: vi.fn(), addContentComment: vi.fn(), addContentCheck: vi.fn(), setContentCheck: vi.fn() }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {} }), usePathname: () => "/marketing/7", useSearchParams: () => new URLSearchParams() }));

import type { ReviewPageData } from "@/lib/content/queries";
import { ReviewClient } from "./ReviewClient";

const version = (id: number, body: string) => ({ id, number: id, body, authorType: "human", authorName: "Anna", authorApp: null, createdAt: "2026-12-01T10:00:00Z", basedOnVersionId: id > 1 ? id - 1 : null, assets: [], reviews: [], comments: [], selfScore: null, selfNote: null, changeNote: null });
const data = (n = 2, status = "in_review") => ({
  item: { id: 7, title: "Minta poszt", category: "social", format: null, purpose: null, status, internal: true, currentVersionId: n, liveVersionId: null, campaign: null, outreachCampaign: null, needsHumanAsset: false },
  versions: Array.from({ length: n }, (_, i) => version(n - i, `Text of version ${n - i}`)), reviewers: [], approvals: { approved: 0, required: 1, enoughReviewers: true }, checks: [], isReviewer: false,
}) as unknown as ReviewPageData;
const page = (d: ReviewPageData) => <ReviewClient data={d} userId={1} signedUrls={{}} outreachCampaigns={[]} sendBack={false} />;
const press = (name: string | RegExp) => userEvent.setup().click(screen.getByRole("button", { name }));
const text = () => screen.getByRole("textbox", { name: "Text" });

beforeEach(() => { save.mockReset(); restore.mockReset(); sessionStorage.clear(); });

it("looking at an older version keeps what is being written", async () => {
  render(page(data()));
  await press("Edit");
  await userEvent.type(text(), " and more");
  await press(/^Version 1/);
  expect(screen.getByText("Text of version 1")).toBeVisible();
  expect(screen.queryByRole("textbox", { name: "Text" })).toBeNull(); // out of sight, not gone
  await press("Back to editing");
  expect(text()).toHaveValue("Text of version 2 and more");
});

it("Cancel asks before it throws text away, and does not ask for nothing", async () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(page(data()));
  await press("Edit");
  await press("Cancel");
  expect(ask).not.toHaveBeenCalled();
  await press("Edit");
  await userEvent.type(text(), "!");
  await press("Cancel");
  expect(text()).toHaveValue("Text of version 2!");
  ask.mockReturnValue(true);
  await press("Cancel");
  expect(screen.queryByRole("textbox", { name: "Text" })).toBeNull();
  await press("Edit");
  expect(text()).toHaveValue("Text of version 2");
  ask.mockRestore();
});

it("a page that was left or reloaded gives the text back", async () => {
  const first = render(page(data()));
  await press("Edit");
  await userEvent.type(text(), " half");
  first.unmount();
  render(page(data()));
  await press("Go on editing");
  expect(text()).toHaveValue("Text of version 2 half");
});

it("a newer version that comes in meanwhile takes nothing away, and saving goes on from it", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  save.mockResolvedValue({ ok: true, violations: [] });
  const { rerender } = render(page(data()));
  await press("Edit");
  await userEvent.type(text(), " mine");
  rerender(page(data(3)));
  expect(text()).toHaveValue("Text of version 2 mine");
  const note = screen.getByText(/Version 3 came in/).closest("p")!;
  expect(screen.getByRole("button", { name: /Save/ })).toBeDisabled();
  await userEvent.click(within(note).getByRole("button", { name: "Go on from version 3" }));
  await press(/Save/);
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ basedOnVersionId: 3, body: "Text of version 2 mine" }));
  expect(sessionStorage.length).toBe(0);
  expect(screen.queryByRole("textbox", { name: "Text" })).toBeNull();
});

it("a save without a connection keeps the text and says so", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  save.mockRejectedValue(new TypeError("Failed to fetch"));
  render(page(data()));
  await press("Edit");
  await userEvent.type(text(), " mine");
  await press(/Save/);
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not save. Try again.");
  expect(text()).toHaveValue("Text of version 2 mine");
});

it("an archived item can be brought back", async () => {
  restore.mockResolvedValue({ ok: true, status: "draft" });
  render(page(data(2, "archived")));
  expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  await press("Restore");
  expect(restore).toHaveBeenCalledWith(7);
  expect(refresh).toHaveBeenCalled();
});
