import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const src = readFileSync(path.resolve(__dirname, "../app/(app)/campaigns/[slug]/CampaignAutomations.tsx"), "utf8");

describe("campaign page automation delete", () => {
  it("confirms before deleteAutomation", () => {
    expect(src).toMatch(/confirm\("Delete this rule\?"\)[^;]*deleteAutomation/);
  });
});
