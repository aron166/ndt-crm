import { describe, expect, it } from "vitest";
import { opensAsList } from "./view";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const DESKTOP = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

describe("/leads", () => {
  it.each([["an iPhone", IPHONE], ["an Android phone", ANDROID]])("without a view opens as a list on %s", (_n, ua) => {
    expect(opensAsList(undefined, ua)).toBe(true);
  });
  it("without a view opens as the board on a desktop and when the browser is unknown", () => {
    expect(opensAsList(undefined, DESKTOP)).toBe(false);
    expect(opensAsList(undefined, null)).toBe(false);
  });
  it("a view in the address wins on every device", () => {
    for (const ua of [IPHONE, DESKTOP]) {
      expect(opensAsList("board", ua)).toBe(false);
      expect(opensAsList("queue", ua)).toBe(true);
      expect(opensAsList("lost", ua)).toBe(false);
    }
  });
});
