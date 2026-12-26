import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CampaignStepTemplate } from "@/app/actions/outreach-campaigns";
import { Sending } from "./Sending";

const step = (status: string, live: boolean) => ({ step: 1, staleCount: 0, template: { itemId: 4, title: "First email", status, live } }) as CampaignStepTemplate;
const text = (s: CampaignStepTemplate) => renderToStaticMarkup(<Sending stats={null} steps={[s]} />).replace(/<[^>]+>/g, " ");

describe("the template of a step", () => {
  it("says that the approved version goes on being sent while a newer one is worked on", () => {
    expect(text(step("in_review", true))).toMatch(/Waiting for review, live version in use/);
  });
  it("says it only when there is one, and not twice", () => {
    expect(text(step("in_review", false))).not.toMatch(/live version/);
    expect(text(step("live", true))).not.toMatch(/live version/);
  });
});
