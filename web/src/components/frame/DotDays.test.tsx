import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DotDays } from "./DotDays";
import { dotsOf } from "./dots";

describe("dots of a day", () => {
  it("one dot each up to eight, from nine on the number over a few", () => {
    expect(dotsOf(0)).toEqual({ dots: 0, number: null });
    expect(dotsOf(8)).toEqual({ dots: 8, number: null });
    expect(dotsOf(9)).toEqual({ dots: 4, number: 9 });
  });

  it("says the count in words too, and nothing is late on an empty day", () => {
    const out = renderToStaticMarkup(<DotDays label="Next steps" current="mon" days={[{ key: "late", label: "Late", count: 0, late: true }, { key: "mon", label: "Mon", count: 12, href: "?day=mon" }]} />);
    expect(out).toMatch(/Mon<span class="sr-only">: 12</);
    expect(out).toContain('aria-current="true"');
    expect(out).not.toContain("data-late");
  });
});
