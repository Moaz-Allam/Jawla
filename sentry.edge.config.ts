// This file configures the initialization of Sentry for edge features (proxy, edge routes, and so on).
// The config you add here will be used whenever one of the edge features is loaded.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  sentryDataCollection,
  sentryDsn,
  sentryEnvironment,
  sentryHosting,
  serverTracesSampler,
} from "./sentry.shared";

Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,
  initialScope: { tags: { hosting: sentryHosting } },

  // Which server requests are traced (sentry.shared.ts): money paths and jobs always, pages sampled.
  tracesSampler: serverTracesSampler,

  dataCollection: sentryDataCollection,
  beforeSend: scrubEvent,
  // Spans are streamed (Sentry 11), so this, not beforeSendTransaction, sees them.
  beforeSendSpan: scrubSpan,
  beforeBreadcrumb: scrubBreadcrumb,
});
