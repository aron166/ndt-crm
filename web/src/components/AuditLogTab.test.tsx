import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/app/actions/audit", () => ({ getEntityHistory: vi.fn() }));
import { AuditLogEntries } from "./AuditLogTab";

const entry = (action: string, before: object | null, after: object | null, entityType = "task") =>
  ({ id: 1, entityType, action, changes: { before, after }, occurredAt: new Date("2026-12-26T10:00:00Z") }) as unknown as Parameters<typeof AuditLogEntries>[0]["entries"][number];
const said = (e: ReturnType<typeof entry>) => renderToStaticMarkup(<AuditLogEntries entries={[e]} />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("the history of a task", () => {
  it("says states and kinds in the words of the task list, not in the codes of the database", () => {
    expect(said(entry("update", { status: "created" }, { status: "in_progress" }))).toContain("Changed Status: To do to In progress");
    expect(said(entry("update", { status: "in_progress" }, { status: "cancelled" }))).toContain("Status: In progress to Deleted");
    expect(said(entry("update", { type: "field_visit" }, { type: "call" }))).toContain("Type: Site to Call");
    expect(said(entry("update", { category: null }, { category: "revenue_generating" }))).toContain("Category: nothing to Brings in money");
    expect(said(entry("create", null, { title: "Call them", status: "created", type: "call", costCode: null }))).toContain("Created Title: Call them, Status: To do, Type: Call");
  });
  it("a day and an hour are written as everywhere, not as the database keeps them", () => {
    expect(said(entry("update", { dueDate: "2026-12-26T09:30:00.000Z" }, { dueDate: "2027-01-05T00:00:00.000Z" }))).toContain("Due: 26 Dec 2026, 10:30 to 5 Jan 2027");
  });
  it("a word nobody knows stays, and the same word on another record is not touched", () => {
    expect(said(entry("update", { status: "odd" }, { status: "done" }))).toContain("Status: odd to Done");
    expect(said(entry("update", { status: "new" }, { status: "created" }, "company"))).toContain("Status: new to created");
  });
});
