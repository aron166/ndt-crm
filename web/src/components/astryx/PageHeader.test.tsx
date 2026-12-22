import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageHeader } from "./PageHeader";

describe("PageHeader", () => {
  it("shows its title unless the page is a tab of a room, and has one h1 either way", () => {
    const own = renderToStaticMarkup(<PageHeader title="Számlák" />);
    const tab = renderToStaticMarkup(<PageHeader tab title="Számlák" />);
    expect(own).not.toContain("srOnly");
    expect(tab).toContain("srOnly");
    for (const html of [own, tab]) expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
