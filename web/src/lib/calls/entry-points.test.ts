import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// C1 (2026-11-12): the places a call is logged, and the writer each one reaches. The side
// effects of each writer are tested next to it (lib/leads/service.test.ts, lib/campaigns/
// service.test.ts, app/actions/outreach-recordcall.test.ts). This pins the wiring, so a new
// button cannot quietly start its own write path.
const src = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("every call entry point reaches the one call-outcome writer", () => {
  it.each([
    ["1 leads board card 'Hívás' (CallOutcomeModal)", "app/(app)/leads/CallOutcomeModal.tsx", /logLeadCall\b/],
    ["2 lead page, the answers of a call", "app/(app)/leads/[id]/v2/useLead.ts", /logLeadCall\(/],
    ["2 lead page, one tap (no answer, wrong number)", "app/(app)/leads/[id]/v2/useQuickCall.tsx", /sendLeadCall\(/],
    ["2 lead page, booking drawer", "app/(app)/leads/[id]/v2/useBookedCall.tsx", /logLeadCall\(/],
    ["3 Régi ügyfelek", "app/actions/past-calls.ts", /recordCall\(/],
    ["4 POST /api/campaigns/:slug/outcome", "app/api/campaigns/[slug]/outcome/route.ts", /recordOutcome\(/],
  ])("%s", (_n, file, call) => {
    expect(src(file)).toMatch(call);
  });

  it("2 the lead page has no other way: it logs through these and never by itself", () => {
    const page = src("app/(app)/leads/[id]/LeadDetailClient.tsx"), hook = src("app/(app)/leads/[id]/v2/useLead.ts");
    expect(page).toMatch(/useLead\(/);
    expect(hook).toMatch(/useQuickCall\(/);
    expect(hook).toMatch(/useBookedCall\(/);
    expect(src("lib/quick-call.ts")).toMatch(/fetch\("\/api\/quick-call"/);
    expect(src("app/api/quick-call/route.ts")).toMatch(/logLeadCall\(/);
  });

  it("5 POST /api/calls/result and the lead UI action use logLeadCallOutcome", () => {
    expect(src("app/api/calls/result/route.ts")).toMatch(/logLeadCallOutcome\(/);
    expect(src("app/actions/leads.ts")).toMatch(/logLeadCallOutcome\(/);
  });

  it("logLeadCallOutcome advances campaign members; recordCall goes through recordOutcome", () => {
    expect(src("lib/leads/service.ts")).toMatch(/advanceMembersForCall\(/);
    expect(src("app/actions/outreach.ts")).toMatch(/recordOutcome\(/);
  });

  it("6 and 7 'Naplózás' / task completion: a free log with no outcome key, by rule NOT an outcome (no stage, task or member change)", () => {
    const s = src("app/actions/interactions.ts");
    for (const w of ["logLeadCallOutcome", "recordOutcome", "advanceMembersForCall", "completeOpenLeadCallTasks"]) expect(s).not.toContain(w);
    expect(src("components/LogInteractionModal.tsx")).toMatch(/logInteraction/);
    expect(src("components/AfterDoneWindow.tsx")).toMatch(/LogInteractionModal/);
    // A ticked task only asks; the shell shows the window. Without it the tick would ask nothing at all.
    expect(src("components/useTaskCompletion.tsx")).toMatch(/useAfterDone\(/);
    expect(src("components/layout/AppShell.tsx")).toMatch(/<AfterDone>\{children\}<\/AfterDone>/);
  });
});
