// This file configures the initialization of Sentry on the server.
// The config you add here will be used whenever the server handles a request.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/

import * as Sentry from "@sentry/nextjs";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  sentryDataCollection,
  sentryDsn,
  sentryEnvironment,
} from "./sentry.shared";

Sentry.init({
  dsn: sentryDsn,
  environment: sentryEnvironment,

  // Define how likely traces are sampled. Adjust this value in production, or use tracesSampler for greater control.
  tracesSampleRate: 1,

  dataCollection: sentryDataCollection,
  beforeSend: scrubEvent,
  // Spans are streamed (Sentry 11), so this, not beforeSendTransaction, sees them.
  beforeSendSpan: scrubSpan,
  beforeBreadcrumb: scrubBreadcrumb,
});
