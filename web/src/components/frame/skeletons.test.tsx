import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ path: "/", query: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useSearchParams: () => new URLSearchParams(at.query), useRouter: () => ({}) }));

import { FormSkeleton } from "./FormSkeleton";
import { ListSkeleton } from "./ListSkeleton";

const show = (path: string, el: React.ReactElement) => {
  [at.path, at.query = ""] = path.split("?");
  const out = renderToStaticMarkup(el);
  return { out, h1: out.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1].replace(/<[^>]+>/g, ""), on: out.match(/<a[^>]*aria-current="page"[^>]*>([^<]*)/)?.[1] };
};
const list = <ListSkeleton at="/companies" main={<button>New company</button>} />;

describe("loading pages", () => {
  it("a list shows its real main button", () => {
    const { out, on } = show("/companies", list);
    expect(on).toBe("Companies");
    expect(out).toContain("New company");
  });

  it("the parent of another tab marks the tab that was clicked, without its own button", () => {
    const { out, on } = show("/companies/past", list);
    expect(on).toBe("Past customers");
    expect(out).not.toContain("New company");
    expect(show("/settings/sales", <FormSkeleton at="/settings" />)).toMatchObject({ on: "Rules and fields", h1: "Settings: Rules and fields" });
    expect(show("/settings?tab=apikeys", <FormSkeleton at="/settings" />).on).toBe("API keys");
  });

  it("on the way to a record the list shows a record", () => {
    const { out, h1 } = show("/companies/12", list);
    expect(h1).toBe("Loading");
    expect(out).not.toContain("New company");
    expect(out).toMatch(/href="\/companies"[^>]*>.*?Companies</);
  });

  it("an address from another room changes nothing", () => expect(show("/tasks", list).on).toBe("Companies"));
});
