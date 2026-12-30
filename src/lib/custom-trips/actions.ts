"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { endCheckout } from "@/lib/bookings/checkout-end";
import { bookingPagePath } from "@/lib/bookings/links";
import { fieldErrors } from "@/lib/bookings/schemas";
import type { AppLocale } from "@/i18n/routing";
import { type DbError, dbError } from "@/lib/db/errors";
import { removeCustomOfferFiles } from "@/lib/media/server";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { localePath } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { getTouristSession } from "@/lib/tourists/queries";
import { emailRequest } from "./emails";
import { customRequestSchema } from "./schemas";

// The customer's side of a custom trip request (spec 0033 AC-1 to AC-5). Always the tourist's OWN
// session: the `api` functions find the request by the caller (the id a page sends only has to match it),
// and audit in the same transaction (rule 7). What the customer wrote is never logged.

export type CustomRequestState =
  { ok: true } | { ok: false; code: string; fields?: Record<string, string> } | null;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

function texts(formData: FormData, name: string): string[] {
  return formData.getAll(name).filter((value) => typeof value === "string");
}

function pageLocale(formData: FormData): AppLocale {
  return text(formData, "locale") === "ar" ? "ar" : "en";
}

/** The tourist's own database client, or null for anyone else. */
async function touristClient() {
  const session = await getTouristSession();
  return session.status === "tourist" && session.email ? createClient() : null;
}

/** An expected refusal's code; anything else is logged and answered as `unavailable`. */
function refusal(error: DbError, operation: string): { ok: false; code: string } {
  const known = dbError(error);
  if (known) return { ok: false, code: known.code };
  logger.error("custom_request.failed", { operation, code: error.code ?? "unknown" });
  return { ok: false, code: "unavailable" };
}

export async function sendCustomRequest(
  _previous: CustomRequestState,
  formData: FormData,
): Promise<CustomRequestState> {
  const supabase = await touristClient();
  if (!supabase) return { ok: false, code: "not_allowed" };

  const parsed = customRequestSchema.safeParse({
    tripDate: text(formData, "tripDate"),
    flexible: formData.get("flexible") === "on",
    city: text(formData, "city"),
    nights: text(formData, "nights"),
    destinationIds: texts(formData, "place"),
    groupType: text(formData, "groupType"),
    adults: text(formData, "adults"),
    childAges: texts(formData, "childAge"),
    activities: texts(formData, "activity"),
    ownActivities: texts(formData, "ownActivity"),
    stay: text(formData, "stay"),
    budget: text(formData, "budget"),
    budgetCurrency: text(formData, "budgetCurrency"),
    locale: text(formData, "locale"),
  });
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error);
    return { ok: false, code: "check_fields", fields };
  }
  const request = parsed.data;

  const send = () =>
    supabase.schema("api").rpc("create_custom_request", {
      p_trip_date: request.tripDate,
      p_flexible: request.flexible,
      p_city: request.city,
      p_nights: request.nights,
      p_group_type: request.groupType,
      p_adults: request.adults,
      p_child_ages: request.childAges,
      p_activities: request.activities,
      p_own_activities: request.ownActivities,
      // The generated types leave out that these may be null.
      p_stay: request.stay as string,
      p_budget_amount: request.budget as number,
      p_budget_currency: (request.budget === null ? null : request.budgetCurrency) as string,
      p_destination_ids: request.destinationIds,
      p_locale: request.locale,
    });
  let { data, error } = await send();
  if (error?.message === "payment_open") {
    // The last request is past its time, with a payment for one of its offers nobody settled yet.
    const refused = await settlePayment(error, formData);
    if (refused) return refused;
    ({ data, error } = await send());
  }
  if (error) {
    const refused = refusal(error, "send");
    if (refused.code === "date_out_of_range") {
      return { ok: false, code: "check_fields", fields: { tripDate: refused.code } };
    }
    return refused;
  }
  const sent = data?.[0];
  logger.info("custom_request.sent", {
    requestId: sent?.request_id,
    agencies: sent?.agency_count,
  });
  if (sent) {
    after(() => emailRequest(sent.request_id));
    after(() =>
      // Nobody's id: the event stands alone and counts only.
      captureServerEvent(
        "custom_request_sent",
        { analyticsId: null, bookingId: crypto.randomUUID() },
        {
          agencies: sent.agency_count,
          adults: request.adults,
          children: request.childAges.length,
          nights: request.nights,
          places: request.destinationIds.length,
          activities: request.activities.length,
          own_activities: request.ownActivities.length,
          locale: request.locale,
        },
      ),
    );
  }
  redirect(localePath(request.locale, "/custom-trips"));
}

/** AC-5: at any time; the page then offers a new request. */
export async function cancelCustomRequest(
  _previous: CustomRequestState,
  formData: FormData,
): Promise<CustomRequestState> {
  return onOwnRequest("cancel", "cancel_my_custom_request", formData);
}

/** Owner 2026-12-30: once, by 7 days. */
export async function extendCustomRequest(
  _previous: CustomRequestState,
  formData: FormData,
): Promise<CustomRequestState> {
  return onOwnRequest("extend", "extend_my_custom_request", formData);
}

/**
 * A payment for one of the offers may still be running: the provider says how it ended first, so money that
 * already arrived is never left without its booking (AC-5, AC-15). Paid: opens the booking. Null: go on.
 */
async function settlePayment(error: DbError, formData: FormData): Promise<CustomRequestState> {
  const open = dbError(error)?.detail ?? {};
  const ended = await endCheckout(String(open.booking_id));
  if (ended === "paid") {
    redirect(bookingPagePath(String(open.reference), pageLocale(formData)));
  }
  return ended === "unavailable" ? { ok: false, code: "payment_open" } : null;
}

async function onOwnRequest(
  operation: string,
  name: "cancel_my_custom_request" | "extend_my_custom_request",
  formData: FormData,
): Promise<CustomRequestState> {
  const supabase = await touristClient();
  if (!supabase) return { ok: false, code: "not_allowed" };
  const id = z.uuid().safeParse(text(formData, "requestId"));
  if (!id.success) return { ok: false, code: "not_found" };
  const ask = () => supabase.schema("api").rpc(name, { p_request_id: id.data });
  let { error } = await ask();
  if (operation === "cancel" && error?.message === "payment_open") {
    const refused = await settlePayment(error, formData);
    if (refused) return refused;
    ({ error } = await ask());
  }
  if (error) return refusal(error, operation);
  // Cancelling takes the offers with it; their photos leave storage once the page has answered.
  if (operation === "cancel") after(removeCustomOfferFiles);
  revalidatePath("/[locale]/custom-trips", "page");
  return { ok: true };
}
