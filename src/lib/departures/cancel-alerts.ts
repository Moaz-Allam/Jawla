import "server-only";
import { sendOpsAlert } from "@/lib/bookings/notifications";
import { logger } from "@/lib/observability/logger";
import { appOrigin } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Owner 2026-12-11: a departure may be cancelled with bookings on it. Each booking still CONFIRMED
 * gets one team alert, so an admin cancels it with a full refund (the existing admin cancel, "The
 * agency" as who cancels, which also emails the tourist). Holds need nothing: the hold and payment
 * functions refuse a cancelled departure and refund a late payment on their own. Runs after the
 * cancel committed, so it never throws; the alerts carry the reference only, never personal data.
 */
export async function alertConfirmedBookingsOfCancelledDeparture(
  departureId: string,
  cancelledBy: "admin" | "agency",
): Promise<number> {
  try {
    const { data, error } = await createAdminClient()
      .from("bookings")
      .select("id, reference")
      .eq("departure_id", departureId)
      .eq("status", "CONFIRMED");
    if (error) throw new Error(error.code ?? "unknown");
    for (const booking of data) {
      await sendOpsAlert(
        {
          reason: "departure_cancelled",
          reference: booking.reference,
          // A code; the alert text says who (admin.emails.alertBody.departure_cancelled).
          detail: cancelledBy,
          amount: null,
          adminUrl: `${appOrigin()}/admin/bookings/${booking.reference}`,
        },
        `${booking.id}:departure_cancelled:${departureId}`,
      );
    }
    if (data.length > 0) {
      logger.info("departure.cancelled_with_bookings", {
        departureId,
        bookings: data.length,
        cancelledBy,
      });
    }
    return data.length;
  } catch (error) {
    logger.error("departure.cancel_alert_failed", {
      departureId,
      error: error instanceof Error ? error.message : "unknown",
    });
    return 0;
  }
}
