import { expect, it, vi } from "vitest";

const findMany = vi.hoisted(() => vi.fn(async (q: { where: object }) => (q ? [] : [])));
vi.mock("@/lib/db", () => ({ db: { person: { findMany } } }));
import { GET } from "./route";

it("a deleted person is not offered", async () => {
  await GET(new Request("http://localhost/api/search/persons?q=a"));
  expect(findMany.mock.lastCall![0].where).toMatchObject({ tenantId: 1, deletedAt: null });
});
