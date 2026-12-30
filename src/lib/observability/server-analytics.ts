import "server-only";
import { PostHog } from "posthog-node";
import type { AnalyticsEvent } from "./analytics";
import { logger } from "./logger";
import { scrubPii } from "./pii";

// Server side product events (spec 0004 AC-33): `payment_succeeded` and `booking_confirmed` fire
// when a verified payment confirms a booking, under the tourist's anonymous PostHog id captured at
// Reserve Now so funnels connect. Without that id the booking id is used with person processing off,
// so no person profile is ever created from it. No personal data in any event (rule 3).

type Properties = Record<string, string | number | boolean | null | undefined>;

let client: PostHog | null | undefined;

function posthog(): PostHog | null {
  if (client !== undefined) return client;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;
  client = token && host ? new PostHog(token, { host, flushAt: 1, flushInterval: 0 }) : null;
  return client;
}

/** Sends one event and waits for it; never throws (analytics must not break a payment path). */
export async function captureServerEvent(
  event: Extract<
    AnalyticsEvent,
    | "payment_succeeded"
    | "booking_confirmed"
    | "cancellation_requested"
    | "cancellation_request_sent"
    | "review_posted"
    | "review_edited"
    | "review_deleted"
    | "review_hidden"
    | "review_reply_posted"
    | "promo_applied"
    | "promo_refused"
    | "custom_request_sent"
    | "custom_offer_booked"
  >,
  who: { analyticsId: string | null; bookingId: string },
  properties: Properties = {},
): Promise<void> {
  const ph = posthog();
  if (!ph) return;
  try {
    await ph.captureImmediate({
      distinctId: who.analyticsId ?? who.bookingId,
      event,
      properties: {
        ...scrubPii(properties),
        ...(who.analyticsId ? {} : { $process_person_profile: false }),
      },
    });
  } catch {
    logger.warn("analytics.server_event_failed", { event });
  }
}
