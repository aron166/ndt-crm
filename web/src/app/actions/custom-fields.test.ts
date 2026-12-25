import { beforeEach, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/actor", () => ({ requireCrmUser: vi.fn().mockResolvedValue(null), requirePermission: vi.fn().mockResolvedValue(null) }));
const rows = vi.hoisted(() => [] as { key: string }[]);
vi.mock("@/lib/db", () => ({
  db: {
    pipeline: { findFirst: vi.fn(async () => ({ id: 9, customFields: rows })) },
    pipelineCustomField: {
      // As the database does it: one key once per pipeline.
      create: vi.fn(async ({ data }: { data: { key: string } }) => {
        if (rows.some((r) => r.key === data.key)) throw new Error("Unique constraint failed on (pipeline_id, key)");
        rows.push({ key: data.key });
        return { id: rows.length };
      }),
    },
  },
}));
import { upsertCustomField } from "./custom-fields";

const add = (label: string) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ pipelineId: "9", label, type: "text" })) f.set(k, v);
  return upsertCustomField(f);
};
beforeEach(() => { rows.length = 0; });

it("accented labels keep their letters, so two different fields never share a key", async () => {
  for (const l of ["Kár", "Kör", "Mérés helye", "Őr"]) expect(await add(l)).toEqual({ success: true });
  expect(rows.map((r) => r.key)).toEqual(["kar", "kor", "meres_helye", "or"]);
});

it("labels that still give the same key, or none, get a number", async () => {
  for (const l of ["Kor", "Kór", "KOR!", "???"]) expect(await add(l)).toEqual({ success: true });
  expect(rows.map((r) => r.key)).toEqual(["kor", "kor_2", "kor_3", "field"]);
});

it("an option with a comma is refused in a multiple choice, where the saved ticks are joined with commas", async () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ pipelineId: "9", label: "Méret", type: "multi_select", options: "kicsi\n20-50, vegyes" })) f.set(k, v);
  expect(await upsertCustomField(f)).toEqual({ error: expect.stringContaining("20-50, vegyes") });
  expect(rows).toEqual([]);
  f.set("type", "single_select");
  expect(await upsertCustomField(f)).toEqual({ success: true });
});
