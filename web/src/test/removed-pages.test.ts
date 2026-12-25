import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig, { REMOVED_PAGES } from "../../next.config";

const app = join(__dirname, "..", "app");
const page = (p: string) => ["(app)", ""].some((g) => existsSync(join(app, g, p, "page.tsx")));

describe("old addresses", () => {
  it.each(REMOVED_PAGES)("%s leads to %s, which exists", (from, to) => {
    expect([page(from), page(to)]).toEqual([false, true]);
  });

  it("a more specific address stands above its parent, the first match wins", () => {
    const from = REMOVED_PAGES.map(([f]) => f);
    for (const [i, f] of from.entries()) expect(from.slice(0, i).filter((p) => f.startsWith(`${p}/`))).toEqual([]);
  });

  it("everything under an old address leads there too, and the API is left alone", async () => {
    const rules = await nextConfig.redirects!();
    for (const [from, to] of REMOVED_PAGES) {
      expect(rules).toContainEqual({ source: from, destination: to, permanent: false });
      expect(rules).toContainEqual({ source: `${from}/:path*`, destination: to, permanent: false });
    }
    expect(rules.filter((r) => r.source.startsWith("/api"))).toEqual([]);
  });
});
