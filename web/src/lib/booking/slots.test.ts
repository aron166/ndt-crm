import { describe, it, expect } from "vitest";
import { haversineKm } from "./slots";

const BUDAPEST = { lat: 47.4979, lng: 19.0402 };
const GYOR = { lat: 47.6875, lng: 17.6504 };

describe("haversineKm", () => {
  it("is ~0 for identical points", () => {
    expect(haversineKm(BUDAPEST, BUDAPEST)).toBeCloseTo(0, 6);
  });

  it("is roughly right for a known pair (Budapest to Győr, ~105-115km)", () => {
    const km = haversineKm(BUDAPEST, GYOR);
    expect(km).toBeGreaterThanOrEqual(105);
    expect(km).toBeLessThanOrEqual(115);
  });
});
