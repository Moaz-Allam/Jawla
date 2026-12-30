"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { endCheckout } from "@/lib/bookings/checkout-end";
import { revalidatePublicPages } from "@/lib/cache/public-pages";
import { dbError } from "@/lib/db/errors";
import { removeCustomOfferFiles } from "@/lib/media/server";
import { logger } from "@/lib/observability/logger";
import { customTripsSwitchSchema, removalSchema } from "./schemas";

// What an admin does with custom trips (spec 0033), under their own session; the database audits each in the
// same transaction (rule 7).

/** The switch (AC-25): off, test with one agency, or on. Customer pages show the ways in only while it is on. */
export async function setCustomTrips(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = customTripsSwitchSchema.safeParse({
    mode: formData.get("mode"),
    testAgencyId: formData.get("testAgencyId") ?? "",
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("site_settings")
    .update({
      custom_trips: parsed.data.mode,
      custom_trips_test_agency_id: parsed.data.testAgencyId,
    })
    .eq("id", true)
    .select("custom_trips");
  if (error) {
    const known = dbError(error);
    if (known) return fail(known.code);
    if (error.code === "42501") return fail("forbidden");
    if (error.code === "23503") return fail("not_found");
    throw new Error(`setCustomTrips failed (${error.code ?? "unknown"}).`);
  }
  if (!data || data.length !== 1) return fail("forbidden");
  logger.info("site_settings.custom_trips", { mode: parsed.data.mode });
  revalidatePublicPages();
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
  return ok(undefined);
}

/** AC-24: removes an open request with its offers; the traveler can send a new one. */
export async function removeCustomRequest(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return remove("admin_remove_custom_request", formData);
}

/** AC-24: removes one offer; its agency cannot answer that request again. */
export async function removeCustomOffer(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return remove("admin_remove_custom_offer", formData);
}

async function remove(
  name: "admin_remove_custom_request" | "admin_remove_custom_offer",
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = removalSchema.safeParse({
    id: formData.get("id"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));
  const ask = () =>
    guard.supabase.schema("api").rpc(name, { p_id: parsed.data.id, p_reason: parsed.data.reason });

  let { error } = await ask();
  if (error?.message === "payment_open") {
    // Its traveler is in checkout: the provider says how that ended first, so money is never left without
    // its booking (AC-15).
    const ended = await endCheckout(String(dbError(error)?.detail?.booking_id));
    if (ended === "paid") return fail("custom_trip_just_paid");
    if (ended === "unavailable") return fail("payment_open");
    ({ error } = await ask());
  }
  if (error) {
    const known = dbError(error);
    if (known) return fail(known.code);
    if (error.code === "42501") return fail("forbidden");
    throw new Error(`${name} failed (${error.code ?? "unknown"}).`);
  }
  logger.info("custom_trips.removed", { name, id: parsed.data.id });
  after(removeCustomOfferFiles);
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
  revalidatePath("/[locale]/custom-trips", "page");
  return ok(undefined);
}
