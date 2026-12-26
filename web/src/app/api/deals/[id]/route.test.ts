import { describe, it, expect, vi, beforeEach } from "vitest";

const { deal, auth } = vi.hoisted(() => ({
  deal: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  auth: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: { deal } }));
vi.mock("@/lib/leads/api", async (orig) => ({ ...(await orig<typeof import("@/lib/leads/api")>()), leadApiCtx: auth }));
import { GET, PATCH } from "./route";

const params = { params: Promise.resolve({ id: "9" }) };
const req = (method = "GET") => new Request("http://x/api/deals/9", { method, ...(method === "GET" ? {} : { body: JSON.stringify({ stage_id: 2 }) }) });

beforeEach(() => {
  vi.clearAllMocks();
  auth.mockResolvedValue({ ctx: { tenantId: 4, actorAgentId: "app" } });
});

describe("/api/deals/:id", () => {
  it("an old deal is still read, inside the key's own business", async () => {
    deal.findFirst.mockResolvedValue({ id: 9, title: "Régi munka", value: "1200", pipeline: { name: "P", stages: [], customFields: [] } });
    const r = await GET(req(), params);
    expect([r.status, await r.json()]).toMatchObject([200, { ok: true, deal: { id: 9, value: 1200 } }]);
    expect(deal.findFirst.mock.calls[0][0].where).toEqual({ id: 9, tenantId: 4 });
  });

  it("a write is answered 410 and changes nothing: jobs come from accepted offers", async () => {
    const r = await PATCH(req("PATCH"));
    expect(r.status).toBe(410);
    expect(await r.json()).toEqual({ error: "Jobs now come from accepted offers. The old deals can only be read." });
    for (const f of Object.values(deal)) expect(f).not.toHaveBeenCalled();
  });

  it("a write without a valid key is still a 401", async () => {
    auth.mockResolvedValue({ res: new Response("{}", { status: 401 }) });
    expect((await PATCH(req("PATCH"))).status).toBe(401);
  });
});
