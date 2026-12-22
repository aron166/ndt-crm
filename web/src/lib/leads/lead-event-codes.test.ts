import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { LOST_REASONS } from "./lifecycle";
import { MANUAL_LEAD_SOURCES } from "./schema";
import { SOURCES } from "./sources";

// The event log cannot be erased, so it copies a source or a lost reason only when it is one of these codes.
// A new code in the app needs a migration that replaces lead_event_value; until then it is only named in the log.
const sql = readFileSync("prisma/migrations/20261222200000_lead_events_and_proposals/migration.sql", "utf8");
const codes = (field: string) => [...new RegExp(`WHEN '${field}' THEN v = ANY \\(ARRAY\\[(.*?)\\]`).exec(sql)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();

it("the log knows every source and lost reason the app knows", () => {
  expect(codes("source")).toEqual([...new Set([...SOURCES, ...MANUAL_LEAD_SOURCES])].sort());
  expect(codes("lost_reason")).toEqual([...LOST_REASONS].sort());
});
