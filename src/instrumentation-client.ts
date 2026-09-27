import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { sentryDataCollection, sentryDsn, sentryEnvironment } from "../sentry.shared";

// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,

  // Replay integration defaults mask all text and block all media.
  integrations: [Sentry.replayIntegration()],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  // General session recording is PostHog's job; Sentry records only sessions that hit an error,
  // so phones don't run two full recorders.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,

  dataCollection: sentryDataCollection,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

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
    session_recording: {
      maskAllInputs: true,
      // Wrap any element that displays PII (e.g. traveler names) with data-ph-mask.
      maskTextSelector: "[data-ph-mask]",
    },
    debug: process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_POSTHOG_DEBUG === "1",
  });
}
