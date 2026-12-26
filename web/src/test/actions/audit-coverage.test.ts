import { describe, it, expect, vi, beforeEach } from "vitest";

// Action-level audit-coverage tests. The goal is to lock the audit invariant:
// each mutation type must produce exactly one audit row with the correct
// entityType + action, so the gaps found via graphify cannot silently return.
//
// We mock the audit module (assert the call), the db (return minimal rows),
// next/cache (revalidatePath is a no-op here), and crypto (deterministic).

// Hoisted so the mock objects exist before the (hoisted) vi.mock factories run.
const { audit, db } = vi.hoisted(() => ({
  audit: vi.fn(),
  db: {
    integrationCredential: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    company: { findFirst: vi.fn() },
    tag: { upsert: vi.fn(), findFirst: vi.fn() },
    tagging: { upsert: vi.fn(), findUnique: vi.fn(), deleteMany: vi.fn() },
  },
}));

vi.mock("@/lib/audit", async (orig) => ({ ...(await orig<object>()), audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/crypto", () => ({ encrypt: (v: string) => `enc(${v})` }));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/actor", () => {
  const getActor = async (_t?: number) => ({ userId: 1, email: "a@b.c" });
  return { getActor, NOT_A_CRM_USER: "NOT_A_CRM_USER", requireCrmUser: async (t: number) => ((await getActor(t)).userId == null ? "NOT_A_CRM_USER" : null),
    requirePermission: async (t: number) => ((await getActor(t)).userId == null ? "NOT_A_CRM_USER" : null),
};
});

import { saveIntegrationCredential, disconnectIntegration } from "@/app/actions/integrations";
import { addTag, removeTag } from "@/app/actions/tags";

function fd(entries: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return f;
}

beforeEach(() => {
  audit.mockReset();
  Object.values(db).forEach((model) =>
    Object.values(model).forEach((fn) => (fn as ReturnType<typeof vi.fn>).mockReset())
  );
});

describe("integration credential audit coverage", () => {
  it("logs a create when no credential exists yet (without leaking values)", async () => {
    db.integrationCredential.findUnique.mockResolvedValue(null);
    db.integrationCredential.upsert.mockResolvedValue({ id: 3 });

    await saveIntegrationCredential("gmail", { apiKey: "super-secret" });

    expect(audit.mock.calls[0][0]).toBe("integration_credential");
    expect(audit.mock.calls[0][2]).toBe("create");
    // The secret value must never appear in the audit payload.
    expect(JSON.stringify(audit.mock.calls[0])).not.toContain("super-secret");
  });

  it("logs an update when the credential already exists", async () => {
    db.integrationCredential.findUnique.mockResolvedValue({ id: 3 });
    db.integrationCredential.upsert.mockResolvedValue({ id: 3 });

    await saveIntegrationCredential("gmail", { apiKey: "k" });

    expect(audit.mock.calls[0][2]).toBe("update");
  });

  it("disconnectIntegration logs an update", async () => {
    db.integrationCredential.findUnique.mockResolvedValue({ id: 3, isActive: true });
    db.integrationCredential.updateMany.mockResolvedValue({ count: 1 });

    await disconnectIntegration("gmail");

    expect(audit.mock.calls[0][0]).toBe("integration_credential");
    expect(audit.mock.calls[0][2]).toBe("update");
  });
});

describe("tagging audit coverage", () => {
  it("addTag logs a tagging create", async () => {
    db.company.findFirst.mockResolvedValue({ id: 1 });
    db.tag.upsert.mockResolvedValue({ id: 1, name: "vip" });
    db.tagging.upsert.mockResolvedValue({ id: 99 });

    await addTag("company", 1, "vip");

    expect(audit.mock.calls[0][0]).toBe("tagging");
    expect(audit.mock.calls[0][2]).toBe("create");
  });

  it("removeTag logs a tagging delete", async () => {
    db.company.findFirst.mockResolvedValue({ id: 1 });
    db.tag.findFirst.mockResolvedValue({ id: 1 });
    db.tagging.findUnique.mockResolvedValue({ id: 99 });
    db.tagging.deleteMany.mockResolvedValue({ count: 1 });

    await removeTag("company", 1, 1);

    expect(audit.mock.calls[0][0]).toBe("tagging");
    expect(audit.mock.calls[0][2]).toBe("delete");
  });
});
