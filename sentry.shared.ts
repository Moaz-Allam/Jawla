import { SENSITIVE_PARAMS, stripSensitiveParams } from "./src/lib/observability/pii";

// Shared Sentry settings for client, server, and edge.
// Rule 3 (project-overview §4): tourist PII (name, email, phone, nationality) never leaves our system,
// so user info, request bodies, identifying headers/cookies, and sensitive query params are dropped.

export const sentryDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

// Vercel's environment name, else the plain Node host's (Hostinger: DEPLOY_ENV, inlined into the
// browser bundle as NEXT_PUBLIC_DEPLOY_ENV by next.config.ts), else NODE_ENV.
export const sentryEnvironment =
  process.env.NEXT_PUBLIC_VERCEL_ENV ??
  process.env.VERCEL_ENV ??
  (process.env.NEXT_PUBLIC_DEPLOY_ENV || undefined) ??
  process.env.DEPLOY_ENV ??
  process.env.NODE_ENV;

// Which host served the event ("vercel" or "node"), so the two hosts can be told apart in Sentry
// while both run (owner 2026-12-21: Hostinger main, Vercel standby).
export const sentryHosting = process.env.NEXT_PUBLIC_HOSTING || "node";

// Messages that are never the app's own errors, so Sentry drops them (client `ignoreErrors`).
// Sentry JAWLA-3: Turbopack's development hot reload client rejects when it reloads a CSS chunk
// whose <link> the page no longer has. Only `next dev` runs that client; a full reload fixes it.
export const sentryIgnoreErrors = [/^No link element found for chunk \/_next\/static\/.+\.css$/];

const denyIdentifying = ["forwarded", "-ip", "remote-", "via", "-user"];

// The previous page's address, search text included, travels in the Referer header: a GET form is a
// hard navigation, so `document.referrer` is the listing address with `?q=`. Both spellings, because
// the SDK matches terms as substrings of the header name.
const denyReferrer = ["referer", "referrer"];

export const sentryDataCollection = {
  userInfo: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  httpBodies: [],
  httpHeaders: { deny: [...denyIdentifying, ...denyReferrer] },
  cookies: { deny: denyIdentifying },
  // Spans are streamed (Sentry 11 default), so beforeSendTransaction never sees them: the SDK filters
  // span URLs (`url.full`, `url.query`) with this list alone. Terms match as key substrings, so `q`
  // also hides keys like `query` (fine, telemetry only).
  urlQueryParams: { deny: [...denyIdentifying, ...SENSITIVE_PARAMS] },
};

// Booking links carry an access token (spec 0004 AC-28): strip it (and contact details) from every
// URL an event or breadcrumb carries, on top of the query param deny list above.
type UrlBearing = { url?: string; query_string?: unknown; headers?: Record<string, unknown> };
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
  // Second line behind the `httpHeaders` deny list: any referer value still on the event.
  const headers = event.request?.headers;
  if (headers) {
    for (const [name, value] of Object.entries(headers)) {
      if (/^referr?er$/i.test(name) && typeof value === "string") {
        headers[name] = stripSensitiveParams(value);
      }
    }
  }
  event.breadcrumbs?.forEach(scrubBreadcrumb);
  return event;
}

/** A value that may hold an address: a path, a full URL, a bare query, or "METHOD /path". */
function scrubAddress(value: string): string {
  if (value.startsWith("?")) return stripSensitiveParams(`/${value}`).slice(1);
  const withMethod = /^([A-Z]+ )(\/.*|https?:\/\/.*)$/.exec(value);
  if (withMethod) return `${withMethod[1]}${stripSensitiveParams(withMethod[2]!)}`;
  return stripSensitiveParams(value);
}

type ScrubbableSpan = { name: string; attributes: Record<string, unknown> };

/**
 * `beforeSendSpan` for streamed spans (Sentry 11's default `traceLifecycle: 'stream'`, where
 * `beforeSendTransaction` never runs): the second line behind `urlQueryParams`, so no span name or
 * attribute carries a token, contact detail, or search text.
 */
export function scrubSpan<T extends ScrubbableSpan>(span: T): T {
  span.name = scrubAddress(span.name);
  for (const [key, raw] of Object.entries(span.attributes)) {
    if (typeof raw === "string") {
      span.attributes[key] = scrubAddress(raw);
    } else if (
      raw &&
      typeof raw === "object" &&
      typeof (raw as { value?: unknown }).value === "string"
    ) {
      (raw as { value: string }).value = scrubAddress((raw as { value: string }).value);
    }
  }
  return span;
}

// Server traces cost function CPU on every request they cover (owner 2026-12-17: Vercel's free plan
// has 4 hours a month). Money paths and background jobs are always traced; page renders are sampled;
// HEAD requests (uptime checks and bots) never are. The browser's own decision is not inherited, or a
// fully sampled browser would trace every server render again.
const ALWAYS_TRACED =
  /^[A-Z]+ \/(?:api\/(?:webhooks|checkout|cron|payments)|\[locale\]\/(?:checkout|bookings))(?:\/|$)/;
export const SERVER_PAGE_TRACE_RATE = 0.05;

export function serverTracesSampler({ name }: { name: string }): number {
  if (name.startsWith("HEAD ")) return 0;
  if (ALWAYS_TRACED.test(name)) return 1;
  return SERVER_PAGE_TRACE_RATE;
}
