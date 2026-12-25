import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

// The business comes from the signed-in person's membership (lib/access/current.ts), from an app key, or, for the
// server's own mailbox and daily jobs, from HOME_TENANT_ID. A typed-in 1 would serve one business's data to another.
const ROOT = path.join(__dirname, "..");
const FIXED = /TENANT_ID\s*=\s*\d|\btenantId\s*[:=]\s*\d|\btenantId\s*\?\?\s*\d|\b(getActor|requireCrmUser|requirePermission|userLeadCtx)\(\s*\d/;
const HOME_USERS = ["app/api/cron/", "app/api/webhooks/resend/", "lib/access/home.ts"];

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? files(p) : /\.tsx?$/.test(p) && !/\.test\./.test(p) && !p.startsWith(__dirname) ? [p] : [];
});

describe("no fixed tenant", () => {
  const sources = files(ROOT).map((p) => ({ name: path.relative(ROOT, p), text: fs.readFileSync(p, "utf8") }));
  it("no code names a business by number", () => {
    expect(sources.filter((f) => f.name !== "lib/access/home.ts" && FIXED.test(f.text)).map((f) => f.name)).toEqual([]);
  });
  it("only the server's own jobs use the home business", () => {
    expect(sources.filter((f) => f.text.includes("HOME_TENANT_ID") && !HOME_USERS.some((u) => f.name.startsWith(u))).map((f) => f.name)).toEqual([]);
  });
});
