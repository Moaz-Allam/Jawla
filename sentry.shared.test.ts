import { describe, expect, it } from "vitest";
import { SENSITIVE_PARAMS } from "./src/lib/observability/pii";
import { scrubBreadcrumb, scrubEvent, sentryDataCollection } from "./sentry.shared";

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

  // Spec 0005 AC-16: streamed spans skip beforeSendTransaction, so this list is the only filter on
  // span URLs. It must cover every param stripSensitiveParams strips, search text included.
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

  it("leaves events without URLs alone", () => {
    expect(scrubEvent({})).toEqual({});
    expect(scrubBreadcrumb({ message: "x" } as { data?: Record<string, unknown> })).toEqual({
      message: "x",
    });
  });
});
