import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}) }));

import { PageHeader } from "./PageHeader";

const html = (props: Parameters<typeof PageHeader>[0]) => renderToStaticMarkup(<PageHeader {...props} />);
const h1 = (out: string) => [...out.matchAll(/<h1[^>]*>(.*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
/** Where the first link leads and what it says. */
const back = (out: string) => { const m = /<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/.exec(out)!; return [m[1], m[2].replace(/<[^>]+>/g, "")]; };

describe("PageHeader", () => {
  it("a list: the room and its list in one h1, the lists as tabs, the current one marked", () => {
    const out = html({ at: "/quotes" });
    expect(h1(out)).toEqual(["Sales: Offers"]);
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    expect(out).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/quotes"|<a[^>]*href="\/quotes"[^>]*aria-current="page"/);
    expect(out).toContain('href="/companies/past"');
  });

  it("a room with one list has no tabs", () => {
    const out = html({ at: "/tasks" });
    expect(h1(out)).toEqual(["Tasks"]);
    expect(out).not.toContain("<nav");
  });

  it("a record: the way back and its name, no tabs", () => {
    const out = html({ at: "/companies", record: "Minta Kft." });
    expect(h1(out)).toEqual(["Minta Kft."]);
    expect(back(out)).toEqual(["/companies", "Companies"]);
    expect(out).not.toContain("<nav");
  });

  it("the way back can keep the list as it was", () => {
    expect(back(html({ at: "/leads", record: "Minta", back: "/", backLabel: "Dashboard" }))).toEqual(["/", "Dashboard"]);
  });

  it("facts and buttons are there only when given", () => {
    expect(html({ at: "/tasks", facts: "15 due", main: <button>New task</button> })).toMatch(/15 due.*New task/);
  });
});
