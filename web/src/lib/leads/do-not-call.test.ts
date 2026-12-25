import { expect, it } from "vitest";
import { findDoNotCall } from "./do-not-call";

it("a lead deleted while the list is read is left out, the page does not crash", async () => {
  // Prisma reads the proposals and their leads in two queries: a delete in between leaves a proposal without its lead.
  const client = {
    lead: { findMany: async () => [] },
    leadProposal: { findMany: async () => [
      { id: 1, leadId: 10, note: null, lead: null },
      { id: 2, leadId: 11, note: null, lead: { assignedToId: 5 } },
    ] },
  } as unknown as Parameters<typeof findDoNotCall>[1];
  expect(await findDoNotCall(1, client)).toEqual([11]);
});
