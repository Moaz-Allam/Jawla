// Booking status labels for the agency portal (spec 0007 AC-8): message keys under
// `portal.bookings.status`. Only states a booking that was ever confirmed can be in.

export const PORTAL_BOOKING_STATUSES = [
  "CONFIRMED",
  "COMPLETED",
  "CUSTOMER_CANCELLED",
  "AGENCY_CANCELLED",
  "ADMIN_CANCELLED",
] as const;

export type PortalBookingStatus = (typeof PORTAL_BOOKING_STATUSES)[number];

const KEYS: Record<PortalBookingStatus, string> = {
  CONFIRMED: "confirmed",
  COMPLETED: "completed",
  CUSTOMER_CANCELLED: "cancelledByTourist",
  AGENCY_CANCELLED: "cancelledByAgency",
  ADMIN_CANCELLED: "cancelledByLeal",
};

/** The message key for a status; anything unexpected reads as confirmed's neutral fallback key. */
export function bookingStatusKey(status: string): string {
  return (KEYS as Record<string, string>)[status] ?? "other";
}

/** Badge tone: confirmed and completed read as success, every cancellation as neutral. */
export function bookingStatusTone(status: string): "success" | "neutral" {
  return status === "CONFIRMED" || status === "COMPLETED" ? "success" : "neutral";
}
