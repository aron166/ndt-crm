// @vitest-environment node
import { execFileSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { openLead, type LeadFacts, type LeadWriter } from "./open-lead";

const facts: LeadFacts = { tenantId: 1, source: "corvid", sourceApp: "corvid", channel: "cold_email", status: "new", receivedDate: new Date(), companyId: 3 };
const writer = () => ({ $executeRaw: vi.fn(async () => 1), lead: { create: vi.fn(async () => ({ id: 5 })) } });

describe("the one door for leads", () => {
  it("no other code creates a lead", () => {
    const files = execFileSync("grep", ["-rlE", String.raw`\.lead\.(create|createMany|createManyAndReturn|upsert)\(`, "src", "--include=*.ts", "--include=*.tsx"], { encoding: "utf8" })
      .trim().split("\n").filter((f) => !/\.test\.tsx?$/.test(f));
    expect(files).toEqual(["src/lib/leads/open-lead.ts"]);
  });

  it("names the actor before the write", async () => {
    const tx = writer();
    expect(await openLead(tx as unknown as LeadWriter, facts, { userId: 7 })).toEqual({ id: 5 });
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.lead.create.mock.invocationCallOrder[0]);
  });

  it("refuses one that is with nobody: a person or a company is needed", async () => {
    const tx = writer(), nobody = { ...facts, companyId: null };
    await expect(openLead(tx as unknown as LeadWriter, nobody, { userId: 7 })).rejects.toThrow("a person or a company");
    expect(tx.lead.create).not.toHaveBeenCalled();
    await expect(openLead(tx as unknown as LeadWriter, nobody, { userId: 7 }, { privatePersonId: 4 })).resolves.toEqual({ id: 5 });
  });

  it.each(["source", "sourceApp", "channel"] as const)("refuses a lead without %s", async (k) => {
    const tx = writer();
    await expect(openLead(tx as unknown as LeadWriter, { ...facts, [k]: " " }, { userId: null })).rejects.toThrow(k);
    expect(tx.lead.create).not.toHaveBeenCalled();
  });
});
