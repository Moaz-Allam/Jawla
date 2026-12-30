import "server-only";
import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { Staff } from "@/lib/auth/access";
import { requireStaffPage } from "@/lib/auth/session";
import { agencyCustomTripsOn, loadAgencyBooked } from "@/lib/custom-trips/queries";
import { logger } from "@/lib/observability/logger";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { createClient } from "@/lib/supabase/server";

/**
 * Whether this agency still has to say how Leal pays it (spec 0028). A failed read answers no: the
 * portal never locks an agency out over it, and the database still refuses to publish a trip or add
 * a date without the details.
 */
export async function payoutStepOpen(staff: Staff): Promise<boolean> {
  if (!staff.agency) return false;
  try {
    return (await payoutDetailsOf(await createClient(), staff.agency.id)) === null;
  } catch (error) {
    logger.warn("portal.payout_step_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

/** Whether this agency gets Custom trips now (spec 0033 AC-25). A failed read hides it, never the portal. */
export async function customTripsShown(): Promise<boolean> {
  return shown(agencyCustomTripsOn);
}

/** The menu keeps Custom trips while the switch is off for an agency that has booked ones to run (AC-25). */
export async function customTripsInMenu(locale: AppLocale): Promise<boolean> {
  return shown(
    async () => (await agencyCustomTripsOn()) || (await loadAgencyBooked(locale)).length > 0,
  );
}

async function shown(read: () => Promise<boolean>): Promise<boolean> {
  try {
    return await read();
  } catch (error) {
    logger.warn("portal.custom_trips_read_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return false;
  }
}

/**
 * For portal pages that wait for the required payout step (spec 0028): all of them except Bookings
 * (travelers may already be on their way) and the step itself.
 */
export async function requirePortalPage(locale: AppLocale): Promise<Staff> {
  const staff = await requireStaffPage("portal", locale);
  if (await payoutStepOpen(staff)) redirect({ href: "/portal/payout", locale });
  return staff;
}
