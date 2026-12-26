import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { Textarea } from "./textarea";

it("says its rows as a height too: field-sizing would leave them out", () => {
  expect(renderToStaticMarkup(<Textarea rows={4} />)).toMatch(/rows="4".*min-height:max\(var\(--ui-control-h\), calc\(4lh \+ 18px\)\)/);
  expect(renderToStaticMarkup(<Textarea />)).not.toContain("style=");
});
