import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useRouter: () => ({}) }));
vi.mock("./AstryxProviders", () => ({ useTheme: () => ({ theme: "light", toggle: () => {} }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

import { Menu } from "./Menu";

const none = () => {};
const menu = (path: string, late = {}, toReview = 0) => {
  at.path = path;
  const out = renderToStaticMarkup(<Menu person="Anna" business="Minta Kft." late={late} toReview={toReview} onSearch={none} onNewTask={none} onNewSale={none} />);
  return { out, text: out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") };
};

describe("Menu", () => {
  it("counts are words", () => {
    const { text } = menu("/", { "/leads": 4, "/quotes": 2, "/tasks": 1 }, 3);
    expect(text).toContain("Sales 6 late");
    expect(text).toContain("Tasks 1 late");
    expect(text).toContain("Marketing 3 to review");
  });

  it("nothing late, nothing said", () => expect(menu("/").text).not.toMatch(/late|to review/));

  it("one room is marked, also on a page inside it", () => {
    const { out } = menu("/companies/past");
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toMatch(/<a[^>]*(aria-current="page"[^>]*href="\/leads"|href="\/leads"[^>]*aria-current="page")/);
  });
});
