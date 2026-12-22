import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("@/lib/integrations/google-calendar", () => ({ CALLBACK_TAG: "callback" }));

import { dismissReason, findHeldReplies, notHeldContact, replyText } from "./reply-check";

describe("findHeldReplies", () => {
  it("keeps every reply that was never hot, also one with an unknown or missing intent", async () => {
    const row = (id: number, customFields: unknown) => ({ id, assignedToId: 7, customFields, companyId: null, contact: null, createdAt: new Date(), statusHistory: [] });
    const findMany = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([ // first: leads with a no to decide on
      row(1, { explee: { intent: "email_changed" } }), row(2, { explee: { intent: "hot_lead" } }), row(3, { explee: { intent: null } }),
      row(4, null), row(5, { explee: { intent: "recipient_gone", hot: true } }), row(6, { explee: { intent: "new_word" } }),
      row(7, { explee: { intent: "email_changed", whyHot: "Érdekel" } }), row(8, { explee: { intent: "email_changed", whyHot: " " } }), row(9, { explee: { intent: "question", whyHot: "Érdekel", saidNo: true } }),
    ]);
    const held = await findHeldReplies({ lead: { findMany }, interaction: { findMany: async () => [] }, task: { findMany: async () => [] }, auditLog: { findMany: async () => [] } } as never, 3, 9);
    expect(held.map((h) => [h.id, h.intent])).toEqual([[1, "email_changed"], [3, null], [4, null], [6, "new_word"], [8, "email_changed"], [9, "question"]]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ tenantId: 3, id: 9, outcome: "open" });
    expect(findMany.mock.calls[1][0].where).toMatchObject({ tenantId: 3, id: 9, sourceApp: "explee" });
  });
});

describe("replyText", () => {
  it.each([
    ["Re: Betonvizsgálat\n\nMár nem dolgozom itt.\n\nÜdv,\nTeszt Elek\n\nOn Mon, Dec 1, 2026 at 9:00 AM Minta Kft. <a@example.test>\nwrote:\n> Jó napot!", "Már nem dolgozom itt.\n\nÜdv,\nTeszt Elek"],
    ["RE: Ajánlat\r\n\r\nÍrjon a kollégámnak.\r\n\r\nMinta Kft. <a@example.test> ezt írta (időpont: 2026. dec. 1., K, 9:00):\r\n> Szia", "Írjon a kollégámnak."],
    ["Új címem van.\n\nFeladó: Minta Kft.\nElküldve: hétfő", "Új címem van."],
    ["Új címem van.\n\n-----Eredeti üzenet-----\nszöveg", "Új címem van."],
  ])("cuts the subject and the quoted mail (%#)", (notes, text) => expect(replyText(notes)).toBe(text));
  it("an answer under the quote is shown whole, never as nothing", () => {
    expect(replyText("Re: x\n\n> Jó napot!\nMár nem itt dolgozom.")).toContain("Már nem itt dolgozom.");
  });
  it("empty or only a subject: nothing to show; long: cut", () => {
    expect(replyText(null)).toBeNull();
    expect(replyText("Re: x")).toBeNull();
    expect(replyText("a".repeat(900))).toHaveLength(601);
  });
});

it("the closing reason follows the reply", () => {
  expect([dismissReason("recipient_gone"), dismissReason("email_changed"), dismissReason("question"), dismissReason(null), dismissReason("recipient_gone", true)])
    .toEqual(["invalid_contact", "invalid_contact", "unqualified", "unqualified", "no_need"]);
});
it("no waiting lead: no filter", () => { expect(notHeldContact([])).toEqual({}); });
