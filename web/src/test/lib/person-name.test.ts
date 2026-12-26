import { beforeEach, expect, it, vi } from "vitest";

const { db, update } = vi.hoisted(() => { const update = vi.fn(); return { update, db: { person: { findFirst: vi.fn() } } }; });
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/db", () => ({ db }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/leads/actor-stamp", async (orig) => ({ ...(await orig<object>()), asActor: async (_a: unknown, fn: (tx: unknown) => unknown) => fn({ person: { update } }) }));
vi.mock("@/lib/access/current", () => ({ currentTenantId: async () => 1 }));
vi.mock("@/lib/actor", () => ({ getActor: async () => ({ userId: 1 }), requireCrmUser: async () => null, requirePermission: async () => null }));

import { updatePerson } from "@/app/actions/persons";

beforeEach(() => { update.mockReset(); db.person.findFirst.mockResolvedValue({ id: 1, firstName: "Anna", lastName: "", email: null, phone: null, linkedinUrl: null, notes: null }); });

it("a save that changes nothing confirms the number on the screen, never puts an old one back", async () => {
  db.person.findFirst.mockResolvedValue({ id: 1, firstName: "Anna", lastName: "", email: null, phone: "+36301112222", linkedinUrl: null, notes: null });
  expect(await updatePerson(1, { phone: "+36300000000", onlyConfirm: true })).toEqual({ error: "The number was changed in the meantime. Refresh the page" });
  expect(update).not.toHaveBeenCalled();
});

it("a person keeps at least one name: without any they are a blank line in every list", async () => {
  expect(await updatePerson(1, { firstName: " " })).toEqual({ error: "Give at least one name" });
  expect(update).not.toHaveBeenCalled();
  expect(await updatePerson(1, { firstName: "", lastName: "Kiss" })).toEqual({ success: true });
});
