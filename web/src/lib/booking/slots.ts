import type { Booking } from "./conflicts";

/** Where a visit is, and the straight-line distance between two of them. PURE module. */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface SlotBooking extends Booking {
  /** Where this visit is. Missing coordinates simply cannot help the routing. */
  point?: GeoPoint | null;
}

const EARTH_RADIUS_KM = 6371;

/** Straight-line distance. ponytail: swap for a Distance Matrix call the day
 * the Google key is configured AND companies actually have coordinates — the
 * ranking below only reads `nearestKm`, so nothing else changes. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}
