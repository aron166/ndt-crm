import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("./CallButton", () => ({ CallButton: () => null }));

import { CallQueue } from "./CallQueue";
import { QueueRow } from "./QueueRow";

const now = new Date("2026-12-22T10:00:00Z");
const base = { groups: [], statuses: [], now, recall: 0, lost: 0, owner: "me", ownerName: null, total: 0, loaded: 0 };

describe("lead list", () => {
  it("an empty stage says so, and does not claim there are no leads at all", () => {
    const html = renderToStaticMarkup(<CallQueue {...base} stage={{ label: "Minősítve", allHref: "/leads?view=queue" }} />);
    expect(html).toContain("Nincs lead ebben a szakaszban: Minősítve.");
    expect(html).not.toContain("Nincs rád osztott");
    expect(renderToStaticMarkup(<CallQueue {...base} stage={null} />)).toContain("Nincs rád osztott");
  });
  it("a row says what kind of lead it is and when a later call is due", () => {
    const row = { id: 1, name: "Minta Kft.", personName: null, role: null, town: null, phone: null, tier: "A", attempts: 0,
      nextAction: "Hívás", nextDue: new Date("2027-01-15T08:00:00Z"), status: "new" };
    const html = renderToStaticMarkup(<QueueRow row={row} group="later" now={now} stageLabel="Új" />);
    expect(html).toContain("jan. 15.");
    expect(html).toContain("Gépérdeklődő");
  });
});
