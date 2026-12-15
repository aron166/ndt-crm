import { describe, it, expect, vi, beforeEach } from "vitest";

const syncExplee = vi.fn();
vi.mock("@/lib/leads/explee-sync", () => ({ syncExplee: (...a: unknown[]) => syncExplee(...a) }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));

import { GET } from "./route";

describe("GET /api/cron/explee-sync", () => {
  beforeEach(() => {
    syncExplee.mockReset();
    vi.stubEnv("CRON_SECRET", "s3cret");
  });

  it("401s without or with a wrong bearer secret, and does not sync", async () => {
    expect((await GET(new Request("https://x/api/cron/explee-sync"))).status).toBe(401);
    expect((await GET(new Request("https://x/api/cron/explee-sync", { headers: { authorization: "Bearer no" } }))).status).toBe(401);
    expect(syncExplee).not.toHaveBeenCalled();
  });

  it("runs the sync for tenant 1 with the right secret", async () => {
    syncExplee.mockResolvedValue({ created: 2, updated: 1, skipped: 0, messages: 5, errors: 0 });
    const res = await GET(new Request("https://x/api/cron/explee-sync", { headers: { authorization: "Bearer s3cret" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, created: 2, updated: 1 });
    expect(syncExplee).toHaveBeenCalledWith(1);
  });
});
