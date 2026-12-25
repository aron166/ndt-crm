import { expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", () => ({ audit: vi.fn() }));
vi.mock("@/lib/actor", () => ({ requireCrmUser: vi.fn().mockResolvedValue(null), requirePermission: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn() }));
const updateMany = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db", () => ({ db: { pipelineStage: { updateMany } } }));
import { upsertStage } from "./deals";

const save = async (probability: string) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ pipelineId: "9", stageId: "2", name: "Elveszett", position: "1", probability })) f.set(k, v);
  expect(await upsertStage(f)).toEqual({ success: true });
  return updateMany.mock.calls.at(-1)![0].data.probability;
};

it("0% is saved as 0, not as the default 50", async () => { expect(await save("0")).toBe(0); });
it("nothing typed is the default 50, anything else stays as typed", async () => {
  expect(await save("")).toBe(50);
  expect(await save("15")).toBe(15);
});
