import { describe, expect, it } from "vitest";
import { SENSITIVE_PARAMS } from "./src/lib/observability/pii";
import {
  scrubBreadcrumb,
  scrubEvent,
  scrubSpan,
  sentryDataCollection,
  sentryIgnoreErrors,
  SERVER_PAGE_TRACE_RATE,
  serverTracesSampler,
} from "./sentry.shared";

// Rule 3: tourist PII never reaches Sentry.
describe("sentryDataCollection", () => {
  it("never sends user info or request bodies", () => {
    expect(sentryDataCollection.userInfo).toBe(false);
    expect(sentryDataCollection.httpBodies).toEqual([]);
    expect(sentryDataCollection.databaseQueryData).toBe(false);
  });

  it("drops query params that can carry booking access or contact details", () => {
    for (const param of ["token", "email", "phone", "code"]) {
      expect(sentryDataCollection.urlQueryParams.deny).toContain(param);
    }
  });

  // Review 06a: a GET form is a hard navigation, so the Referer header carries the listing's `?q=`.
  // Spans are streamed too, so the SDK's header deny list is the only filter on their attributes.
  it("never collects the referer header, in either spelling", () => {
    expect(sentryDataCollection.httpHeaders.deny).toContain("referer");
    expect(sentryDataCollection.httpHeaders.deny).toContain("referrer");
  });

  // Spec 0005 AC-16: streamed spans skip beforeSendTransaction, so this list is the SDK's filter on
  // span URLs (scrubSpan is the second line). It must cover every param stripSensitiveParams strips.
  it("filters every sensitive param from span URLs, search text included", () => {
    expect(SENSITIVE_PARAMS).toContain("q");
    for (const param of SENSITIVE_PARAMS) {
      expect(sentryDataCollection.urlQueryParams.deny).toContain(param);
    }
  });
});

// Spec 0004 AC-28: booking links carry an access token that must never reach Sentry.
describe("scrubEvent and scrubBreadcrumb", () => {
  const link = "https://leal.world/ar/bookings/BK-7KQ2MX?token=secret-token&lang=ar";

  it("strips the token from the request URL and query string", () => {
    const event = scrubEvent({
      request: { url: link, query_string: "token=secret-token&lang=ar" },
    });
    expect(event.request?.url).toBe("https://leal.world/ar/bookings/BK-7KQ2MX?lang=ar");
    expect(event.request?.query_string).toBe("lang=ar");
  });

  it("strips the token from navigation and fetch breadcrumbs", () => {
    const event = scrubEvent({
      breadcrumbs: [
        { data: { from: "/checkout/BK-7KQ2MX", to: "/bookings/BK-7KQ2MX?token=secret-token" } },
        { data: { url: link, method: "GET" } },
      ],
    });
    expect(JSON.stringify(event)).not.toContain("secret-token");
    expect(scrubBreadcrumb({ data: { url: link } }).data?.url).not.toContain("secret-token");
  });

  it("strips search text and tokens from a referer header, whatever its casing", () => {
    const event = scrubEvent({
      request: {
        url: "https://leal.world/trips?sort=newest",
        headers: {
          Referer: "https://leal.world/trips?q=anna&sort=newest",
          referer: "/bookings/BK-7KQ2MX?token=secret-token",
          "User-Agent": "Mozilla/5.0",
        },
      },
    });
    expect(event.request?.headers?.Referer).toBe("https://leal.world/trips?sort=newest");
    expect(event.request?.headers?.referer).toBe("/bookings/BK-7KQ2MX");
    expect(event.request?.headers?.["User-Agent"]).toBe("Mozilla/5.0");
    expect(JSON.stringify(event)).not.toContain("anna");
    expect(JSON.stringify(event)).not.toContain("secret-token");
  });

  it("leaves events without URLs alone", () => {
    expect(scrubEvent({})).toEqual({});
    expect(scrubBreadcrumb({ message: "x" } as { data?: Record<string, unknown> })).toEqual({
      message: "x",
    });
  });
});

// Streamed spans (Sentry 11): `beforeSendSpan` is the second line behind the URL deny list, for the
// span name and every attribute that holds an address or a query (2026-12-06, replacing the
// `beforeSendTransaction` hook the SDK ignores in this mode).
describe("scrubSpan", () => {
  it("strips tokens and search text from the name and address attributes", () => {
    const span = scrubSpan({
      name: "GET /bookings/BK-7KQ2MX?token=secret-token",
      attributes: {
        "url.full": "https://leal.world/trips?q=private-search&page=2",
        "url.query": "?q=private-search&page=2",
        "http.route": "/sign-in?next=%2Ftrips%3Fq%3Dprivate-search",
        wrapped: { value: "/bookings?token=secret-token", unit: undefined },
        count: 3,
      },
    });
    expect(JSON.stringify(span)).not.toMatch(/secret-token|private-search/);
    expect(span.name).toBe("GET /bookings/BK-7KQ2MX");
    expect(span.attributes["url.full"]).toBe("https://leal.world/trips?page=2");
    expect(span.attributes["url.query"]).toBe("?page=2");
    expect(span.attributes.count).toBe(3);
  });

  it("leaves a span without sensitive values unchanged", () => {
    const span = { name: "/trips/[slug]", attributes: { "url.full": "https://leal.world/trips" } };
    expect(scrubSpan(structuredClone(span))).toEqual(span);
  });
});

// Sentry JAWLA-3: only Turbopack's development hot reload message is dropped, nothing of the app's.
describe("sentryIgnoreErrors", () => {
  const ignored = (message: string) => sentryIgnoreErrors.some((pattern) => pattern.test(message));

  it("drops the hot reload CSS chunk rejection", () => {
    expect(
      ignored("No link element found for chunk /_next/static/chunks/src_app_globals_162hn9o.css"),
    ).toBe(true);
  });

  it("keeps every other error", () => {
    expect(ignored("ReferenceError: reserveButton is not defined")).toBe(false);
    expect(ignored("Loading chunk /_next/static/chunks/app.js failed")).toBe(false);
    expect(ignored("No link element found for chunk /_next/static/chunks/app.js")).toBe(false);
  });
});

// Owner 2026-12-17: server traces cost function CPU, so only money paths and jobs are always traced.
describe("serverTracesSampler", () => {
  it("always traces payments, checkout, bookings, and background jobs", () => {
    for (const name of [
      "POST /api/webhooks/xpay",
      "GET /api/checkout/[reference]/status",
      "POST /api/cron/reconcile-payments",
      "GET /[locale]/checkout/[reference]",
      "GET /[locale]/bookings/[reference]",
    ]) {
      expect(serverTracesSampler({ name })).toBe(1);
    }
  });

  it("samples page renders and never traces HEAD requests", () => {
    expect(serverTracesSampler({ name: "GET /[locale]/trips/[slug]" })).toBe(
      SERVER_PAGE_TRACE_RATE,
    );
    expect(serverTracesSampler({ name: "GET /[locale]" })).toBe(SERVER_PAGE_TRACE_RATE);
    expect(SERVER_PAGE_TRACE_RATE).toBeLessThan(0.2);
    expect(serverTracesSampler({ name: "HEAD /[locale]" })).toBe(0);
    expect(serverTracesSampler({ name: "HEAD /api/webhooks/xpay" })).toBe(0);
  });
});
