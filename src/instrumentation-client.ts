import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { config as configureZod } from "zod/v4/core";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  sentryDataCollection,
  sentryDsn,
  sentryEnvironment,
  sentryHosting,
  sentryIgnoreErrors,
} from "../sentry.shared";
import { isStaffPath } from "./lib/auth/paths";
import {
  hasSensitiveParams,
  scrubAnalyticsEvent,
  scrubRecordingEvent,
  stripSensitiveParams,
} from "./lib/observability/pii";

// Zod's fast parser probes `new Function`, which our CSP (no 'unsafe-eval') refuses: the probe is
// caught, but the browser still reports a CSP violation on every page. `jitless` skips the probe in
// the browser only; the server keeps the fast parser. The setting is global (`globalThis`).
configureZod({ jitless: true });

// Staff pages show temporary passwords, staff email, and phone: no recorder starts there (spec 0002
// AC-16). StaffPrivacy stops one already running after client navigation from a public page.
const onStaffPage = isStaffPath(window.location.pathname);

// Sentry's replay records the page address and links as they are (no hook can scrub its snapshots),
// so it stays off while the address carries search text or a token (spec 0005 AC-16).
const onSensitiveAddress = hasSensitiveParams(window.location.href);

// This file configures the initialization of Sentry on the client.
// The added config here will be used whenever a users loads a page in their browser.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,
  initialScope: { tags: { hosting: sentryHosting } },
  ignoreErrors: sentryIgnoreErrors,

  // Replay integration defaults mask all text and block all media.
  integrations: [
    Sentry.replayIntegration({
      // Runs on Sentry's own replay events (breadcrumbs, navigation spans), not on DOM snapshots:
      // URLs there lose access tokens and search text like every other URL.
      beforeAddRecordingEvent: (event) => scrubRecordingEvent(event),
    }),
  ],

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  // General session recording is PostHog's job; Sentry records only sessions that hit an error,
  // so phones don't run two full recorders.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: onStaffPage || onSensitiveAddress ? 0 : 1.0,

  dataCollection: sentryDataCollection,
  beforeSend: scrubEvent,
  // Spans are streamed (Sentry 11), so this, not beforeSendTransaction, sees them.
  beforeSendSpan: scrubSpan,
  beforeBreadcrumb: scrubBreadcrumb,
});

// Sentry's replay notes the current address when it starts, so it buffers again only once the
// address is the clean page the navigation was heading to (no transition end hook exists here).
let replayResumeTimer: number | undefined;

function resumeReplayAt(target: string) {
  window.clearInterval(replayResumeTimer);
  const giveUpAt = Date.now() + 10_000;
  // The next navigation replaces or clears this timer, so it only waits for the target or gives up.
  replayResumeTimer = window.setInterval(() => {
    const arrived = window.location.href === target;
    if (arrived) Sentry.getReplay()?.startBuffering();
    if (arrived || Date.now() > giveUpAt) window.clearInterval(replayResumeTimer);
  }, 100);
}

// Runs before a client navigation renders: stop recorders before a staff page's first snapshot,
// not after it (StaffPrivacy is a backstop that runs after mount). Sentry's replay also pauses before
// an address with search text and buffers again on the next clean public page.
export function onRouterTransitionStart(href: string, navigationType: string) {
  Sentry.captureRouterTransitionStart(href, navigationType);
  const url = new URL(href, window.location.origin);
  if (isStaffPath(url.pathname)) {
    window.clearInterval(replayResumeTimer);
    if (posthog.__loaded) posthog.stopSessionRecording();
    void Sentry.getReplay()?.stop();
  } else if (hasSensitiveParams(url.href)) {
    window.clearInterval(replayResumeTimer);
    void Sentry.getReplay()?.stop();
  } else {
    resumeReplayAt(url.href);
  }
}

// PostHog (spec 0001, AC-19). Without a token (local, tests, CI) it stays off instead of erroring.
const projectToken = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

if (projectToken) {
  posthog.init(projectToken, {
    // First-party proxy (next.config.ts rewrites) so ad blockers don't drop events.
    api_host: "/ingest",
    ui_host: "https://us.posthog.com",
    // Spec 0010 AC-4: PostHog drops events from automated browsers (`navigator.webdriver`). Only the
    // e2e build's fake token (scripts/e2e.mjs, whose events go to a local sink) turns that filter off;
    // real traffic keeps it.
    opt_out_useragent_filter: projectToken === "phc_e2e_local_only",
    defaults: "2026-01-30",
    capture_exceptions: true,
    // Heatmap events key their data by the full page address (search text, booking tokens), and the
    // product uses no heatmaps: off whatever the PostHog project's own setting says (review 06a).
    capture_heatmaps: false,
    // Tourists are anonymous; profiles only for identified staff (cheaper, less personal data).
    person_profiles: "identified_only",
    disable_session_recording: onStaffPage,
    session_recording: {
      maskAllInputs: true,
      // Wrap any element that displays PII (e.g. traveler names) with data-ph-mask.
      maskTextSelector: "[data-ph-mask]",
      // Recorded links and head tags repeat the page address, search text included (spec 0005
      // AC-16). Snapshots are compressed before before_send, so URLs are scrubbed as they are recorded.
      maskAttributeFn: (_name, value) => stripSensitiveParams(value),
    },
    // Booking-access links may carry tokens or contact details in the URL (rule 3), and listing
    // addresses carry search text: every address PostHog attaches is scrubbed.
    before_send: (event) => (event ? scrubAnalyticsEvent(event) : event),
    debug: process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_POSTHOG_DEBUG === "1",
  });
}
