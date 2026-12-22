import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const connectWithCode = vi.fn();
vi.mock("@/lib/actor", () => ({ getActor: vi.fn().mockResolvedValue({ userId: 42, email: "u@x.test" }) }));
vi.mock("@/lib/report-error", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/integrations/google-calendar", () => ({
  connectWithCode: (...a: unknown[]) => connectWithCode(...a),
  appBaseUrl: () => "https://crm.example.test",
  GCAL_STATE_COOKIE: "gcal_oauth_state",
}));

import { getActor } from "@/lib/actor";
import { GET } from "./route";

const req = (qs: string, cookie?: string) =>
  new NextRequest(`https://crm.example.test/api/google-calendar/callback?${qs}`, { headers: cookie ? { cookie: `gcal_oauth_state=${cookie}` } : {} });

describe("GET /api/google-calendar/callback", () => {
  beforeEach(() => { connectWithCode.mockReset(); connectWithCode.mockResolvedValue({ ok: true }); });

  it("rejects a wrong state, a missing cookie and another user's state; never exchanges the code", async () => {
    for (const r of [req("code=c&state=evil", "42.good"), req("code=c&state=good"), req("code=c&state=good", "7.good")]) {
      const res = await GET(r);
      expect(res.headers.get("location")).toBe("https://crm.example.test/settings?gcal=bad_state");
    }
    expect(connectWithCode).not.toHaveBeenCalled();
  });

  it("matching state: exchanges the code for this user, clears the cookie, puts no token in the redirect", async () => {
    const res = await GET(req("code=c1&state=good", "42.good"));
    expect(connectWithCode).toHaveBeenCalledWith(1, 42, "c1");
    expect(res.headers.get("location")).toBe("https://crm.example.test/settings?gcal=ok");
    expect(res.headers.get("set-cookie")).toMatch(/gcal_oauth_state=;/);
  });

  it("403 for a non-CRM user", async () => {
    vi.mocked(getActor).mockResolvedValueOnce({ userId: null, email: null });
    expect((await GET(req("code=c&state=good", "42.good"))).status).toBe(403);
  });
});
