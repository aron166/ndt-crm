import { describe, it, expect, vi } from "vitest";

// PR 224 review: a client may not write another user's calendar link through the generic save.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/actor", () => ({ requireCrmUser: vi.fn().mockResolvedValue(null), requirePermission: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/crypto", () => ({ encrypt: (v: string) => `enc:${v}` }));
vi.mock("@/lib/db", () => ({
  db: {
    integrationCredential: {
      findUnique: vi.fn().mockResolvedValue({ id: 1, credentials: { "user:42": "enc:real-token" } }),
      upsert: vi.fn().mockResolvedValue({ id: 1 }),
    },
  },
}));

import { db } from "@/lib/db";
import { saveIntegrationCredential } from "./integrations";

describe("saveIntegrationCredential google_calendar", () => {
  it("keeps stored user links and drops user: keys sent by the client", async () => {
    await saveIntegrationCredential("google_calendar", { clientId: "id", clientSecret: "sec", "user:42": "forged" });
    const creds = vi.mocked(db.integrationCredential.upsert).mock.calls[0][0].update.credentials as Record<string, string>;
    expect(creds).toEqual({ clientId: "enc:id", clientSecret: "enc:sec", "user:42": "enc:real-token" });
  });
});
