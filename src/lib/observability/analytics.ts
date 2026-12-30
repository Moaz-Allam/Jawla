"use client";

import posthog from "posthog-js";
import { scrubPii } from "./pii";

// Typed product events (brief §38). Each build position adds the events it owns; position 12 (spec
// 0010) audited them: every browser event is asserted in e2e/analytics-support.spec.ts (spec 0012's
// tourist account events in e2e/tourist-accounts.spec.ts).
export type AnalyticsEvent =
  | "homepage_viewed"
  | "search_submitted"
  | "filters_applied"
  | "trip_viewed"
  | "agency_viewed"
  | "compare_started"
  | "compare_viewed"
  | "checkout_started"
  | "checkout_abandoned"
  | "payment_attempted"
  | "payment_succeeded"
  | "booking_confirmed"
  | "cancellation_requested"
  // Spec 0019 AC-15: a tourist asked to cancel (the brief's "Cancellation requested" moment).
  | "cancellation_request_sent"
  // Spec 0022: reviews (stars, how written, language; never text, name, reference, or user id).
  | "review_posted"
  | "review_edited"
  | "review_deleted"
  | "review_hidden"
  | "review_reply_posted"
  // Spec 0032: a promo code applied (its percent) or refused (the reason); never the code or email.
  | "promo_applied"
  | "promo_refused"
  // Spec 0033: custom trips, with counts only; never what was asked, a price, or an id.
  | "custom_request_sent"
  | "custom_offer_opened"
  | "custom_offer_booked"
  // Spec 0012 AC-15: tourist accounts, with no email, user id, or booking reference.
  | "tourist_code_requested"
  | "tourist_signed_in"
  | "my_bookings_viewed"
  | "tourist_signed_out";

type Properties = Record<string, string | number | boolean | null | undefined>;

/**
 * Capture an event without PII (rule 3). No-op when PostHog isn't configured. `beacon` sends it with
 * `sendBeacon`, so a navigation right after (to the payment page) does not drop it (spec 0004 AC-33).
 */
export function track(
  event: AnalyticsEvent,
  properties: Properties = {},
  options: { beacon?: boolean } = {},
) {
  if (!posthog.__loaded) return;
  posthog.capture(
    event,
    scrubPii(properties),
    options.beacon ? { transport: "sendBeacon" } : undefined,
  );
}

/** The visitor's anonymous PostHog id, so server events join their funnel (spec 0004 AC-33). */
export function anonymousId(): string | undefined {
  if (!posthog.__loaded) return undefined;
  return posthog.get_distinct_id() || undefined;
}
