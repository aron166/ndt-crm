import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/patchnotes", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/actor", () => ({ getActor: async () => ({ userId: 1 }) }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => 1 }));
vi.mock("@/lib/db", () => ({ db: { patchTestMark: { findMany: async () => [] } } }));
vi.mock("@/lib/patchnotes/github", () => ({ getPatchnotes: get }));
import PatchnotesPage from "./page";

const none = { merged: [], merged7: 0, merged28: 0, backlog: [], decisionAron: [] };
const show = async () => renderToStaticMarkup(await PatchnotesPage()).replace(/<[^>]+>/g, " ");

describe("What's new when it cannot be read", () => {
  beforeEach(() => get.mockReset());

  it("says so in plain words with a button, without a code or the name of a repository", async () => {
    get.mockResolvedValue({ configured: true, repos: [{ repo: "one-app", ...none }], errors: ["one-app: HTTP 401", "one-app: HTTP 401"] });
    const out = await show();
    expect(out).toMatch(/Could not load the news\./);
    expect(out).toMatch(/Try again/);
    expect(out).not.toMatch(/HTTP|401|one-app/);
  });
  it("names no setting of the server when it was never connected", async () => {
    get.mockResolvedValue({ configured: false });
    const out = await show();
    expect(out).toMatch(/not connected/);
    expect(out).not.toMatch(/GITHUB|token|Vercel/i);
  });
  it("keeps what could be read and says that a part is missing", async () => {
    get.mockResolvedValue({ configured: true, repos: [{ repo: "one-app", ...none }, { repo: "two-app", ...none }], errors: ["two-app: request failed"] });
    const out = await show();
    expect(out).toMatch(/one-app/);
    expect(out).toMatch(/Some of the news could not be loaded\./);
  });
});
