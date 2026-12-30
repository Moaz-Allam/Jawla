import "server-only";
import { removeCustomOfferFiles } from "@/lib/media/server";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * After a payment confirmed (spec 0033 AC-17): deletes the offers of the booked request, whose answers now
 * live on the booking's own trip, and their files. The request itself was marked as booked in the payment's
 * transaction, so nothing depends on this: the database's hourly job finishes what a failure here leaves.
 * A booking of a trip from the site has nothing to finish. Never throws.
 */
export async function finishCustomTrip(bookingId: string): Promise<void> {
  try {
    const { data, error } = await createAdminClient()
      .schema("api")
      .rpc("custom_request_finish", { p_booking_id: bookingId });
    if (error) throw new Error(error.code ?? "unknown");
    if (data) await removeCustomOfferFiles();
  } catch (error) {
    logger.error("custom_trip.finish_failed", {
      bookingId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}
