// My bookings row labels and the analytics count bucket (spec 0012 AC-7, AC-15). Pure; unit tested.

export type MyBookingLabel =
  "confirmed" | "completed" | "cancelled" | "refund_pending" | "refunded";

/**
 * AC-7's table. The latest refund labels the row whatever the state ("Cancelled · Refund on its way"
 * or "Cancelled · Refunded"); the database already leaves out refunded duplicate payments, whose
 * booking stays confirmed (`api.my_bookings()`), so a confirmed booking keeps "Confirmed" for them.
 * Without a refund: a confirmed booking whose departure is ahead is "Confirmed", one whose departure
 * passed (or a completed one) is "Completed", and any cancelled state is "Cancelled".
 */
export function myBookingLabel(
  row: { status: string; departsAt: string; latestRefundStatus: string | null },
  now: Date = new Date(),
): MyBookingLabel {
  if (row.latestRefundStatus === "REFUND_PENDING") return "refund_pending";
  if (row.latestRefundStatus === "REFUNDED") return "refunded";
  if (row.status === "CONFIRMED") {
    return Date.parse(row.departsAt) > now.getTime() ? "confirmed" : "completed";
  }
  if (row.status === "COMPLETED") return "completed";
  return "cancelled";
}

/** AC-15: `my_bookings_viewed` carries only a bucket of the count, never the bookings. */
export function countBucket(count: number): "0" | "1" | "2-5" | "6+" {
  if (count <= 0) return "0";
  if (count === 1) return "1";
  return count <= 5 ? "2-5" : "6+";
}
