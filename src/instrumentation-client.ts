import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import {
  scrubBreadcrumb,
  scrubEvent,
  sentryDataCollection,
  sentryDsn,
  sentryEnvironment,
} from "../sentry.shared";
import { isStaffPath } from "./lib/auth/paths";
import { scrubRecordingEvent, stripSensitiveParams } from "./lib/observability/pii";

// Staff pages show temporary passwords, staff email, and phone: no recorder starts there (spec 0002
// AC-16). StaffPrivacy stops one already running after client navigation from a public page.
const onStaffPage = isStaffPath(window.location.pathname);

const URL_PROPERTIES = [
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
  "$pathname",
];

// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,

  // Replay integration defaults mask all text and block all media.
  integrations: [
    Sentry.replayIntegration({
      // The page address in replay meta events loses access tokens like every other URL.
      beforeAddRecordingEvent: (event) => scrubRecordingEvent(event),
    }),
  ],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  // General session recording is PostHog's job; Sentry records only sessions that hit an error,
  // so phones don't run two full recorders.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: onStaffPage ? 0 : 1.0,

  dataCollection: sentryDataCollection,
  beforeSend: scrubEvent,
  beforeSendTransaction: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
});

// Runs before a client navigation renders: stop recorders before a staff page's first snapshot,
// not after it (StaffPrivacy is a backstop that runs after mount).
export function onRouterTransitionStart(href: string, navigationType: string) {
  Sentry.captureRouterTransitionStart(href, navigationType);
  if (isStaffPath(new URL(href, window.location.origin).pathname)) {
    if (posthog.__loaded) posthog.stopSessionRecording();
    void Sentry.getReplay()?.stop();
  }
}

// PostHog (spec 0001, AC-19). Without a token (local, tests, CI) it stays off instead of erroring.
const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (projectToken) {
  posthog.init(projectToken, {
    // First-party proxy (next.config.ts rewrites) so ad blockers don't drop events.
    api_host: "/ingest",
    ui_host: "https://us.posthog.com",
    defaults: "2026-01-30",
    capture_exceptions: true,
    // Tourists are anonymous; profiles only for identified staff (cheaper, less personal data).
    person_profiles: "identified_only",
    disable_session_recording: onStaffPage,
    session_recording: {
      maskAllInputs: true,
      // Wrap any element that displays PII (e.g. traveler names) with data-ph-mask.
      maskTextSelector: "[data-ph-mask]",
    },
    // Booking-access links may carry tokens or contact details in the URL (rule 3).
    before_send: (event) => {
      if (!event?.properties) return event;
      for (const key of URL_PROPERTIES) {
        const value = event.properties[key];
        if (typeof value === "string") event.properties[key] = stripSensitiveParams(value);
      }
      // Replay snapshots carry the page address inside their meta events (G1 review 2026-10-11).
      const snapshots: unknown = event.properties.$snapshot_data;
      if (Array.isArray(snapshots)) {
        event.properties.$snapshot_data = snapshots.map((item) => scrubRecordingEvent(item));
      }
      return event;
    },
    debug: process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_POSTHOG_DEBUG === "1",
  });
}
