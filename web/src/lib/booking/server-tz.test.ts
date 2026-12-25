import { afterEach, describe, expect, it } from "vitest";
import { atLocal, localMinuteOfDay } from "./time";

// Vercel runs in UTC. The booking hours must be Budapest wall-clock there too; src/instrumentation.test.ts covers the clock pin.

const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe("server timezone and booking hours", () => {
  it("the W8b path (booking drawer, GET /api/leads/:id/slots) is Budapest wall-clock under any server TZ", () => {
    for (const tz of ["UTC", "Asia/Tokyo", "America/Los_Angeles", "Europe/Budapest"]) {
      process.env.TZ = tz;
      const t = atLocal({ y: 2026, m: 11, d: 16 }, 8 * 60);
      expect(t.toISOString()).toBe("2026-11-16T07:00:00.000Z");
      expect(localMinuteOfDay(t)).toBe(8 * 60);
    }
  });
});
