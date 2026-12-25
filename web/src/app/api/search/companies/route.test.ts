import { expect, it, vi } from "vitest";

const findMany = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: { company: { findMany } } }));
import { GET } from "./route";

it("answers in the shape the search box shows: a name on every row", async () => {
  findMany.mockResolvedValue([{ id: 70, name: "Minta Kft.", vatNumber: "00000000-0-00" }, { id: 71, name: "Próba Zrt.", vatNumber: null }]);
  const res = await GET(new Request("http://localhost/api/search/companies?q=a"));
  expect(await res.json()).toEqual([{ id: 70, label: "Minta Kft.", sub: "00000000-0-00" }, { id: 71, label: "Próba Zrt." }]);
});

it("a deleted company is not offered", async () => {
  findMany.mockResolvedValue([]);
  await GET(new Request("http://localhost/api/search/companies?q=a"));
  expect(findMany.mock.lastCall![0].where).toMatchObject({ tenantId: 1, deletedAt: null });
});
