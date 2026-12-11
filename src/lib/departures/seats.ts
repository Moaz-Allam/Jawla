import { platform } from "@/config/platform";

// What a departure chip can do (spec 0004 AC-7). Numbers come from the database only (rule 1). Since
// spec 0019 AC-5 (owner 2026-12-10) no page shows a seat count: a date is open or sold out.

export type SeatState = { kind: "sold_out" } | { kind: "available"; available: number };

export function seatState(available: number): SeatState {
  if (available <= 0) return { kind: "sold_out" };
  return { kind: "available", available };
}

/** The most travelers one booking can take on a departure: the per booking cap or what is left (AC-9). */
export function maxTravelers(
  available: number,
  cap: number = platform.maxTravelersPerBooking,
): number {
  return Math.max(0, Math.min(cap, available));
}

/**
 * Owner 2026-12-11: a trip with unlimited seats reports this many free seats on every departure
 * (private.departure_seat_counts); pages show "Unlimited" instead of the number.
 */
export const UNLIMITED_AVAILABLE = 100000;

export function isUnlimitedAvailable(available: number): boolean {
  return available >= UNLIMITED_AVAILABLE;
}
