import { SENSITIVE_PARAMS, stripSensitiveParams } from "./src/lib/observability/pii";

// Shared Sentry settings for client, server, and edge.
// Rule 3 (project-overview §4): tourist PII (name, email, phone, nationality) never leaves our system,
// so user info, request bodies, identifying headers/cookies, and sensitive query params are dropped.

export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export const sentryEnvironment =
  process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV;

const denyIdentifying = ["forwarded", "-ip", "remote-", "via", "-user"];

export const sentryDataCollection = {
  userInfo: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  httpBodies: [],
  httpHeaders: { deny: denyIdentifying },
  cookies: { deny: denyIdentifying },
  // Spans are streamed (Sentry 11 default), so beforeSendTransaction never sees them: the SDK filters
  // span URLs (`url.full`, `url.query`) with this list alone. Terms match as key substrings, so `q`
  // also hides keys like `query` (fine, telemetry only).
  urlQueryParams: { deny: [...denyIdentifying, ...SENSITIVE_PARAMS] },
};

// Booking links carry an access token (spec 0004 AC-28): strip it (and contact details) from every
// URL an event or breadcrumb carries, on top of the query param deny list above.
type UrlBearing = { url?: string; query_string?: unknown };
type ScrubbableEvent = { request?: UrlBearing; breadcrumbs?: ScrubbableBreadcrumb[] };
type ScrubbableBreadcrumb = { data?: Record<string, unknown> };

const BREADCRUMB_URL_KEYS = ["url", "from", "to"];

export function scrubBreadcrumb<T extends ScrubbableBreadcrumb>(breadcrumb: T): T {
  if (!breadcrumb.data) return breadcrumb;
  for (const key of BREADCRUMB_URL_KEYS) {
    const value = breadcrumb.data[key];
    if (typeof value === "string") breadcrumb.data[key] = stripSensitiveParams(value);
  }
  return breadcrumb;
}

export function scrubEvent<T extends ScrubbableEvent>(event: T): T {
  if (event.request?.url) event.request.url = stripSensitiveParams(event.request.url);
  if (event.request && typeof event.request.query_string === "string") {
    event.request.query_string = stripSensitiveParams(`/?${event.request.query_string}`).replace(
      /^\/\??/,
      "",
    );
  }
  event.breadcrumbs?.forEach(scrubBreadcrumb);
  return event;
}
