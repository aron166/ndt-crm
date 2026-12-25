import { describe, it, expect, vi, beforeEach } from "vitest";

// Deal stage (inventory 3.D): the board drag (moveDeal) and the modal "Fázis" select
// (updateDeal) must have the same three effects: stage clock, deal_stage_changed, audit detail.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/audit", async (orig) => ({ ...(await orig<object>()), audit: vi.fn() }));
vi.mock("@/lib/actor", () => ({ requireCrmUser: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/automations/engine", () => ({ runAutomations: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/app/actions/companies", () => ({ deleteCompany: vi.fn() }));
vi.mock("@/app/actions/persons", () => ({ deletePerson: vi.fn() }));
vi.mock("@/lib/db", () => ({
  db: {
    deal: { findFirst: vi.fn(), updateMany: vi.fn(), aggregate: vi.fn() },
    pipelineStage: { findFirst: vi.fn() },
    person: { findFirst: vi.fn() },
    company: { findFirst: vi.fn() },
    pipeline: { findFirst: vi.fn() },
  },
}));

import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { runAutomations } from "@/lib/automations/engine";
import { requireCrmUser } from "@/lib/actor";
import { moveDeal, updateDeal } from "./deals";

type M = ReturnType<typeof vi.fn>;
const d = db as unknown as Record<string, Record<string, M>>;
const DEAL = {
  title: "Régi", stageId: 1, pipelineId: 9, companyId: 7, personId: null, value: null, customFields: {},
  stage: { name: "A" }, company: { name: "Acme" },
};

function form(over: Record<string, string> = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({ title: "Új cím", value: "", expectedCloseDate: "", personId: "", stageId: "1", ...over })) f.set(k, v);
  return f;
}

beforeEach(() => {
  vi.clearAllMocks();
  (requireCrmUser as unknown as M).mockResolvedValue(null);
  d.deal.findFirst.mockResolvedValue(DEAL);
  d.deal.updateMany.mockResolvedValue({ count: 1 });
  d.deal.aggregate.mockResolvedValue({ _max: { position: 4 } });
  d.pipelineStage.findFirst.mockResolvedValue({ id: 2, name: "B", pipelineId: 9 });
});

/** The three effects of a real stage change, whichever control made it. */
function expectStageChangeEffects() {
  const stageWrite = d.deal.updateMany.mock.calls.map((c) => c[0].data).find((x) => x.stageId === 2);
  expect(stageWrite?.stageEnteredAt).toBeInstanceOf(Date);
  expect(runAutomations).toHaveBeenCalledWith(expect.objectContaining({ type: "deal_stage_changed", dealId: 5, toStageId: 2 }));
  expect(audit).toHaveBeenCalledWith("deal", 5, "update", expect.objectContaining({ stageId: 1 }), expect.objectContaining({ stageId: 2, stageName: "B" }), undefined);
}

describe("deal stage change: one path for the board and the modal", () => {
  it("board drag (moveDeal): clock, automation, audit", async () => {
    await moveDeal(5, 2, 0);
    expectStageChangeEffects();
  });

  it("modal 'Fázis' select (updateDeal): the same three effects, and the other fields are saved", async () => {
    expect(await updateDeal(5, form({ stageId: "2" }))).toEqual({ success: true });
    expectStageChangeEffects();
    expect(d.deal.updateMany.mock.calls[0][0].data).toMatchObject({ title: "Új cím" });
    expect(runAutomations).toHaveBeenCalledTimes(1);
  });

  it("a modal save that keeps the stage fires nothing and leaves the clock", async () => {
    expect(await updateDeal(5, form({ stageId: "1" }))).toEqual({ success: true });
    expect(runAutomations).not.toHaveBeenCalled();
    for (const c of d.deal.updateMany.mock.calls) expect(c[0].data.stageEnteredAt).toBeUndefined();
  });

  it("a modal save with no stage chosen keeps the old behaviour (stage cleared, nothing fired)", async () => {
    expect(await updateDeal(5, form({ stageId: "" }))).toEqual({ success: true });
    expect(d.deal.updateMany.mock.calls[0][0].data.stageId).toBeNull();
    expect(runAutomations).not.toHaveBeenCalled();
  });

  it("a stage of another tenant is refused before anything is written", async () => {
    d.pipelineStage.findFirst.mockResolvedValue(null);
    expect(await updateDeal(5, form({ stageId: "99" }))).toMatchObject({ error: expect.any(String) });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
  });

  it("a modal save with a bad stageId leaves the deal unchanged (validated before any write)", async () => {
    d.pipelineStage.findFirst.mockResolvedValue(null);
    expect(await updateDeal(5, form({ stageId: "2", title: "Más" }))).toEqual({ error: "Stage not found" });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("a deal that is gone writes nothing and says so", async () => {
    d.deal.findFirst.mockResolvedValue(null);
    expect(await updateDeal(5, form({ stageId: "2" }))).toEqual({ error: "Job not found" });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
    expect(runAutomations).not.toHaveBeenCalled();
  });

  it("a stage of another pipeline moves the deal into that pipeline, as a board drag does", async () => {
    d.pipelineStage.findFirst.mockResolvedValue({ id: 2, name: "B", pipelineId: 11 });
    expect(await updateDeal(5, form({ stageId: "2" }))).toEqual({ success: true });
    expect(d.deal.updateMany.mock.calls.map((c) => c[0].data).find((x) => x.stageId === 2)).toMatchObject({ pipelineId: 11 });
  });

  it("not a CRM user: refused", async () => {
    (requireCrmUser as unknown as M).mockResolvedValue("NOT_A_CRM_USER");
    expect(await updateDeal(5, form({ stageId: "2" }))).toEqual({ error: "NOT_A_CRM_USER" });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
  });
});

describe("updateDeal: the pipeline's own fields", () => {
  const saved = { fromLeadId: 3, note: "régi", moments: "a,b", kept: "x" };
  const written = () => d.deal.updateMany.mock.calls[0][0].data.customFields;
  beforeEach(() => d.deal.findFirst.mockResolvedValue({ ...DEAL, customFields: saved }));

  it("a field emptied in the window is emptied, the ones not shown stay", async () => {
    expect(await updateDeal(5, form({ cf_note: "", "cf_moments[]": "" }))).toEqual({ success: true });
    expect(written()).toEqual({ fromLeadId: 3, kept: "x" });
  });
  it("a changed field is saved beside the others", async () => {
    await updateDeal(5, form({ cf_note: "új" }));
    expect(written()).toEqual({ ...saved, note: "új" });
  });
  it("a save without any of these fields does not touch them", async () => {
    await updateDeal(5, form());
    expect(written()).toBeUndefined();
  });
});

describe("updateDeal writes only the fields it was sent", () => {
  const only = (fields: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.set(k, v); return f; };
  const written = () => { const data = { ...d.deal.updateMany.mock.calls[0][0].data }; delete data.updatedAt; return data; };

  it("a changed title leaves the stage, contact, value and closing day alone", async () => {
    expect(await updateDeal(5, only({ title: "Új cím" }))).toEqual({ success: true });
    expect(written()).toEqual({ title: "Új cím" });
    expect(runAutomations).not.toHaveBeenCalled();
  });
  it("a field sent empty is emptied", async () => {
    expect(await updateDeal(5, only({ value: "", personId: "", expectedCloseDate: "" }))).toEqual({ success: true });
    expect(written()).toEqual({ value: null, personId: null, expectedCloseDate: null });
  });
  it("an empty title is still refused", async () => {
    expect(await updateDeal(5, only({ title: " " }))).toEqual({ error: "Title is required" });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
  });
});

describe("updateDeal: the company", () => {
  it("another company chosen in the window is saved", async () => {
    d.company.findFirst.mockResolvedValue({ id: 12 });
    expect(await updateDeal(5, form({ companyId: "12" }))).toEqual({ success: true });
    expect(d.deal.updateMany.mock.calls[0][0].data.companyId).toBe(12);
  });
  it("no company, or one of another tenant, is refused before anything is written", async () => {
    d.company.findFirst.mockResolvedValue(null);
    expect(await updateDeal(5, form({ companyId: "" }))).toEqual({ error: "Company is required" });
    expect(await updateDeal(5, form({ companyId: "99" }))).toEqual({ error: "Company not found" });
    expect(d.deal.updateMany).not.toHaveBeenCalled();
  });
});

describe("updateDeal: what is refused and what is recorded", () => {
  it("a deleted company or person counts as not there", async () => {
    d.company.findFirst.mockResolvedValue({ id: 12 });
    d.person.findFirst.mockResolvedValue({ id: 8 });
    await updateDeal(5, form({ companyId: "12", personId: "8" }));
    expect(d.company.findFirst.mock.calls[0][0].where).toMatchObject({ id: 12, tenantId: 1, deletedAt: null });
    expect(d.person.findFirst.mock.calls[0][0].where).toMatchObject({ id: 8, tenantId: 1, deletedAt: null });
  });
  it("the audit row holds every field that changed, an emptied own field included, and no other", async () => {
    d.deal.findFirst.mockResolvedValue({ ...DEAL, value: 100, personId: 8, expectedCloseDate: null, customFields: { note: "régi", kept: "x" } });
    const f = new FormData();
    for (const [k, v] of Object.entries({ value: "", cf_note: "", expectedCloseDate: "" })) f.set(k, v);
    await updateDeal(5, f);
    expect(audit).toHaveBeenCalledWith("deal", 5, "update",
      { value: 100, customFields: { note: "régi", kept: "x" } }, { value: null, customFields: { kept: "x" } });
  });
});
