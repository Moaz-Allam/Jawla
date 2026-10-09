import { platform } from "@/config/platform";

// What a departure chip says (spec 0004 AC-7). Numbers come from the database only (rule 1); the
// wording never invents urgency (rule 2): "Only N seats left" appears only when N really is small.

export type SeatState =
  | { kind: "sold_out" }
  | { kind: "low"; available: number }
  | { kind: "available"; available: number };

export function seatState(
  available: number,
  lowThreshold: number = platform.lowSeatsThreshold,
): SeatState {
  if (available <= 0) return { kind: "sold_out" };
  if (available <= lowThreshold) return { kind: "low", available };
  return { kind: "available", available };
}

/** The most travelers one booking can take on a departure: the per booking cap or what is left (AC-9). */
export function maxTravelers(
  available: number,
  cap: number = platform.maxTravelersPerBooking,
): number {
  return Math.max(0, Math.min(cap, available));
}
