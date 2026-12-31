// Turns database errors into the result codes server actions return (code-standards: expected
// failures are `{ ok: false, code }`). Guard triggers raise SQLSTATE P0001 with the code as the
// message (see supabase/migrations/*_staff_auth.sql and *_trips_catalog.sql); unique violations map
// by constraint or unique index name.

const GUARD_CODES = new Set([
  "immutable_column",
  "forbidden_column",
  "cannot_disable_self",
  "last_admin",
  "agency_disabled",
  "already_disabled",
  // spec 0003 (trips and media)
  "not_found",
  "slug_locked",
  "invalid_transition",
  "trip_incomplete",
  "trip_was_published",
  "media_limit",
  "upload_missing",
  // spec 0027 (media on R2): a reservation refused for its name, type, or size, or over the limit
  "upload_refused",
  "upload_limit",
  "last_photo",
  // spec 0004 (departures); the JSON detail carries the numbers the message needs
  "departure_in_past",
  "departure_exists",
  "invalid_seats",
  "too_many_dates",
  "invalid_local_time",
  "departure_has_bookings",
  "allocation_below_floor",
  "departure_departed",
  // spec 0004 slice 04 (checkout holds)
  "departure_closed",
  "invalid_travelers",
  "too_many_holds",
  "seats_unavailable",
  "hold_expired",
  "invalid_state",
  "invalid_email",
  "invalid_phone",
  "invalid_nationality",
  "invalid_name",
  // spec 0032 (promo codes): unknown and paused codes share promo_invalid
  "promo_invalid",
  "promo_not_started",
  "promo_ended",
  "promo_not_for_trip",
  "promo_not_eligible",
  "promo_changed",
  "promo_too_small",
  "promo_code_taken",
  "promo_code_locked",
  // spec 0034 (trip form changes): add-ons, the way of joining, typed activities
  "add_on_unknown",
  "too_many_add_ons",
  "nationality_required",
  "add_ons_changed",
  "pickup_choice_required",
  "invalid_hotel_name",
  "too_many_typed_requests",
  // spec 0035: a public trip's departure city and its activities every traveler has
  "city_choice_required",
  // spec 0039: a price in dollars or euros with no current exchange rate
  "rate_unavailable",
  "required_add_ons_missing",
  // spec 0004 slice 05 (payment)
  "payment_window_too_short",
  "payment_attempts_exhausted",
  // spec 0006 slice 08a (agency pages): no contact details in public agency text
  "contact_in_text",
  // spec 0007 (agency portal seat write; the floor refusal carries floor, confirmed, held)
  "departure_cancelled",
  // owner 2026-12-11 (agency self service): an admin hid the trip; only an admin publishes it again
  "trip_hidden_by_admin",
  "too_many_drafts",
  "refund_review_pending",
  // spec 0006 slice 08b (verification): Enable is refused while the status is Suspended
  "verification_suspended",
  // amended 2026-11-20: Approved needs every requirement checked, and locks checked items
  "unchecked_items",
  "verification_approved",
  // owner 2026-12-22: approving without checks
  "already_approved",
  // spec 0009 (admin operations); settlement refusals carry {"reference"}, outcome_changed {"percent"}
  "settlement_refunded",
  "invalid_reference",
  "invalid_paid_on",
  "invalid_reason",
  "invalid_action",
  "too_many",
  "mixed_agencies",
  "booking_not_cancellable",
  "invalid_initiator",
  "outcome_changed",
  // spec 0012 (tourist accounts): a tourist's auth user can never get a staff row
  "tourist_account",
  // spec 0019 (saved details and cancellation requests)
  "not_allowed",
  "request_pending",
  "too_many_requests",
  // spec 0022 (customer reviews)
  "reviews_off",
  "booking_not_reviewable",
  "review_window_closed",
  "review_limit",
  "invalid_rating",
  "invalid_comment",
  "contact_details",
  "review_final",
  "review_hidden",
  "invalid_reply",
  "reply_hidden",
  // spec 0028 (agency payout details)
  "invalid_payout_method",
  "invalid_payout_name",
  "invalid_payout_provider",
  "invalid_payout_account",
  "payout_details_required",
  // spec 0024 (a price per date); date_price_conflict carries {"date"}
  "no_child_price",
  "date_price_conflict",
  // spec 0031 (the standard trip form); group_below_dates carries {"date", "seats"}, seats_above_group
  // carries {"max"}, seats_below_group {"min"}, date_time_fixed {"time"}
  "trip_form_required",
  "trip_form_incomplete",
  "trip_photos_needed",
  "group_below_dates",
  "seats_above_group",
  "unlimited_not_offered",
  "photo_box_required",
  "photo_not_landscape",
  "photo_too_small",
  "too_many_option_requests",
  "seats_below_group",
  "date_time_fixed",
  "draft_changed",
  // spec 0033 (custom trips)
  "feature_off",
  "request_open",
  "date_out_of_range",
  "no_agency",
  "invalid_input",
  "already_extended",
  "extend_not_possible",
  "request_closed",
  "photos_needed",
  // other_checkout_open and payment_open carry {"booking_id", "reference"}
  "offer_changed",
  "offer_gone",
  "other_checkout_open",
  "offer_in_checkout",
  "payment_open",
]);

const UNIQUE_CONSTRAINTS: Record<string, string> = {
  cancellation_requests_one_pending: "request_pending",
  agencies_slug_key: "slug_taken",
  staff_members_agency_id_key: "agency_has_login",
  staff_members_email_key: "email_in_use",
  staff_members_pkey: "email_in_use",
  trips_slug_key: "slug_taken",
  destinations_slug_key: "slug_taken",
  destinations_name_lower_key: "name_taken",
  destinations_name_ar_key: "name_ar_taken",
  trip_media_storage_path_key: "already_added",
  trip_media_poster_path_key: "already_added",
  agency_media_storage_path_key: "already_added",
  custom_offer_media_storage_path_key: "already_added",
  agency_media_poster_path_key: "already_added",
  departures_trip_scheduled_key: "departure_exists",
  agency_verification_items_document_path_key: "already_added",
  // Two admins creating the same item at once: the second reloads and saves again.
  agency_verification_items_agency_id_requirement_key: "item_changed",
  trip_options_kind_code_key: "option_exists",
};

export type DbError = { code?: string; message?: string; details?: string | null };

/** Numbers and dates a refusal's message needs (spec 0004: guards put JSON in the error detail). */
export type DbErrorDetail = Record<string, string | number>;

/** The known code for an expected database refusal, or null when the error is unexpected. */
export function dbErrorCode(error: DbError): string | null {
  if (error.code === "P0001" && error.message && GUARD_CODES.has(error.message)) {
    return error.message;
  }
  if (error.code === "23505") {
    // The message names the constraint; the details hold the typed value, so they are searched only
    // when the message names none (a value containing another constraint's name never wins;
    // security review 0018).
    for (const text of [error.message ?? "", error.details ?? ""]) {
      for (const [constraint, code] of Object.entries(UNIQUE_CONSTRAINTS)) {
        if (text.includes(constraint)) return code;
      }
    }
  }
  return null;
}

/**
 * The known code plus the JSON detail some guards attach (for example `{ "floor": 6 }` or
 * `{ "date": "2026-10-16" }`), or null when the error is unexpected. A detail that is plain text
 * (older guards) is left out.
 */
export function dbError(error: DbError): { code: string; detail: DbErrorDetail } | null {
  const code = dbErrorCode(error);
  if (!code) return null;
  return { code, detail: parseDetail(error.details) };
}

function parseDetail(details: string | null | undefined): DbErrorDetail {
  if (!details || !details.startsWith("{")) return {};
  try {
    const value: unknown = JSON.parse(details);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (entry): entry is [string, string | number] =>
          typeof entry[1] === "string" || typeof entry[1] === "number",
      ),
    );
  } catch {
    return {};
  }
}
