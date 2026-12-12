import { describe, expect, it } from "vitest";
import {
  hasSensitiveParams,
  REDACTED,
  redactText,
  scrubAnalyticsEvent,
  scrubPii,
  scrubRecordingEvent,
  stripSensitiveParams,
} from "./pii";

// Rule 3 / spec 0001 AC-21: tourist PII never reaches logs or analytics.
describe("scrubPii", () => {
  it("drops PII-named attributes in any casing", () => {
    expect(
      scrubPii({
        fullName: "Mona Ali",
        customerName: "Mona Ali",
        leadTravelerName: "Mona Ali",
        lead_traveler_email: "mona@example.com",
        phoneNumber: "+20 100 123 4567",
        contactNumber: "01001234567",
        whatsapp: "01001234567",
        travelerNationality: "Egyptian",
        passportNo: "A1234567",
        bookingReference: "BK-00231",
        travelers: 2,
      }),
    ).toEqual({ bookingReference: "BK-00231", travelers: 2 });
  });

  it("drops password attributes (spec 0002 AC-16)", () => {
    expect(
      scrubPii({
        temporaryPassword: "Abcdefgh23456789",
        new_password: "x",
        password: "y",
        userId: "u1",
      }),
    ).toEqual({ userId: "u1" });
  });

  it("redacts email- and phone-looking values under innocent keys", () => {
    expect(
      scrubPii({ note: "call +201001234567", contact_ok: "a@b.co", route: "/checkout" }),
    ).toEqual({
      note: REDACTED,
      route: "/checkout",
    });
    expect(scrubPii({ note: "customer: a@b.co" })).toEqual({ note: REDACTED });
  });

  it("keeps dates, timestamps, UUIDs, and ordinary operational values", () => {
    expect(
      scrubPii({
        seats: 3,
        departureId: "dep_42",
        departsAt: "2026-10-07T10:00:00Z",
        departureDate: "2026-10-07",
        holdId: "550e8400-e29b-41d4-a716-446655440000",
        amountPiasters: 600000,
        ok: true,
        reason: null,
      }),
    ).toEqual({
      seats: 3,
      departureId: "dep_42",
      departsAt: "2026-10-07T10:00:00Z",
      departureDate: "2026-10-07",
      holdId: "550e8400-e29b-41d4-a716-446655440000",
      amountPiasters: 600000,
      ok: true,
      reason: null,
    });
  });
});

describe("stripSensitiveParams", () => {
  it("removes token/email/phone/code query params from absolute and relative URLs", () => {
    expect(stripSensitiveParams("https://leal.world/ar/booking?x=1&token=abc&email=a%40b.co")).toBe(
      "https://leal.world/ar/booking?x=1",
    );
    expect(stripSensitiveParams("/booking?code=123456&x=1")).toBe("/booking?x=1");
  });

  it("removes the signature and key id of a signed R2 address (spec 0021 security review)", () => {
    const signed =
      "https://acct.r2.cloudflarestorage.com/leal-media/trips/t/p.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
      "&X-Amz-Credential=AKID%2F20261212%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261212T000000Z" +
      "&X-Amz-Expires=300&X-Amz-SignedHeaders=host&X-Amz-Signature=abc123";
    const clean = stripSensitiveParams(signed);
    expect(clean).not.toContain("abc123");
    expect(clean).not.toContain("AKID");
    expect(clean).toContain("/leal-media/trips/t/p.jpg");
  });

  it("removes the listing's search text but keeps its filters (spec 0005 AC-16)", () => {
    expect(
      stripSensitiveParams("https://leal.world/trips?q=anna+01001234567&min=300&dur=half"),
    ).toBe("https://leal.world/trips?min=300&dur=half");
    expect(stripSensitiveParams("/ar/destinations/dahab?q=safari")).toBe("/ar/destinations/dahab");
  });

  it("removes sign in's return address, with any search text inside it (spec 0016 AC-3)", () => {
    expect(stripSensitiveParams("https://leal.world/ar/sign-in?next=%2Ftrips%3Fq%3Danna")).toBe(
      "https://leal.world/ar/sign-in",
    );
    expect(stripSensitiveParams("/sign-in?notice=account_deleted&next=/account")).toBe(
      "/sign-in?notice=account_deleted",
    );
  });

  it("removes the same keys from a fragment written as parameters (spec 0012 review L4)", () => {
    expect(
      stripSensitiveParams(
        "https://leal.world/bookings#access_token=eyJ.x.y&refresh_token=r1&expires_in=3600&type=magiclink",
      ),
    ).toBe("https://leal.world/bookings#expires_in=3600&type=magiclink");
    expect(stripSensitiveParams("/ar/bookings/sign-in#token=abc")).toBe("/ar/bookings/sign-in");
    expect(stripSensitiveParams("/bookings?token=a#access_token=b")).toBe("/bookings");
    expect(hasSensitiveParams("https://leal.world/bookings#access_token=x")).toBe(true);
  });

  it("keeps a plain fragment and one without sensitive keys", () => {
    expect(stripSensitiveParams("https://leal.world/terms#refunds")).toBe(
      "https://leal.world/terms#refunds",
    );
    expect(stripSensitiveParams("/trips/x#day=2")).toBe("/trips/x#day=2");
    expect(hasSensitiveParams("https://leal.world/about#team")).toBe(false);
  });

  it("tells whether an address carries a sensitive param (Sentry replay pauses there)", () => {
    expect(hasSensitiveParams("https://leal.world/trips?q=anna&sort=newest")).toBe(true);
    expect(hasSensitiveParams("https://leal.world/bookings/BK-1?token=x")).toBe(true);
    expect(hasSensitiveParams("https://leal.world/trips?sort=newest&page=2")).toBe(false);
    expect(hasSensitiveParams("https://leal.world/trips")).toBe(false);
  });

  it("leaves other values untouched", () => {
    expect(stripSensitiveParams("https://leal.world/trips/siwa?sort=newest")).toBe(
      "https://leal.world/trips/siwa?sort=newest",
    );
    expect(stripSensitiveParams("not a url")).toBe("not a url");
  });
});

describe("redactText", () => {
  it("redacts messages that embed contact details", () => {
    expect(redactText("Booking failed for mona@example.com")).toBe(REDACTED);
    expect(redactText("Agency called back on 0100 123 4567")).toBe(REDACTED);
  });

  it("keeps ordinary messages", () => {
    expect(redactText("Hold expired for BK-00231 after 10 minutes")).toBe(
      "Hold expired for BK-00231 after 10 minutes",
    );
  });
});

describe("scrubRecordingEvent (G1 review 2026-10-11)", () => {
  it("strips access tokens from the page address in replay meta events (PostHog and Sentry)", () => {
    const meta = {
      type: 4,
      data: { href: "https://leal.world/bookings/BK-7KQ2MX?token=secret&x=1", width: 390 },
      timestamp: 1,
    };
    expect(scrubRecordingEvent(meta)).toEqual({
      type: 4,
      data: { href: "https://leal.world/bookings/BK-7KQ2MX?x=1", width: 390 },
      timestamp: 1,
    });
  });

  it("leaves other events and odd shapes alone", () => {
    const incremental = { type: 3, data: { source: 2 } };
    expect(scrubRecordingEvent(incremental)).toBe(incremental);
    expect(scrubRecordingEvent(null)).toBeNull();
    expect(scrubRecordingEvent("compressed")).toBe("compressed");
  });

  // Spec 0005 AC-16: a search page repeats `q` in its links and head tags, which recorders copy as
  // DOM attributes (found by /check verify 2026-10-13).
  it("strips search text from recorded DOM attributes in snapshots and mutations", () => {
    const snapshot = {
      type: 2,
      data: {
        node: {
          type: 0,
          childNodes: [
            {
              type: 2,
              tagName: "meta",
              attributes: { property: "og:url", content: "https://leal.world/trips?q=anna" },
            },
            {
              type: 2,
              tagName: "a",
              attributes: { href: "https://leal.world/destinations/aswan?q=anna&sort=price_asc" },
            },
          ],
        },
      },
    };
    const mutation = {
      type: 3,
      data: { source: 0, attributes: [{ id: 7, attributes: { href: "/trips?q=anna&page=2" } }] },
    };
    const scrubbed = JSON.stringify([scrubRecordingEvent(snapshot), scrubRecordingEvent(mutation)]);
    expect(scrubbed).not.toContain("anna");
    expect(scrubbed).toContain("https://leal.world/destinations/aswan?sort=price_asc");
    expect(scrubbed).toContain("/trips?page=2");
  });
});

describe("scrubAnalyticsEvent (spec 0005 AC-16)", () => {
  it("strips search text from every address PostHog attaches, not only $current_url", () => {
    const event = scrubAnalyticsEvent({
      event: "$autocapture",
      properties: {
        $current_url: "https://leal.world/trips?q=anna",
        $session_entry_url: "https://leal.world/trips?q=anna&sort=newest",
        $elements_chain:
          'a.chip:attr__href="/destinations/aswan?q=anna"href="/destinations/aswan?q=anna"text="Aswan"',
        $elements: [{ tag_name: "a", attr__href: "/destinations/aswan?q=anna", $el_text: "Aswan" }],
        query_length: 4,
      },
      $set_once: { $initial_current_url: "https://leal.world/trips?q=anna" },
    });
    expect(JSON.stringify(event)).not.toContain("anna");
    expect(event.properties.$session_entry_url).toBe("https://leal.world/trips?sort=newest");
    expect(event.properties.$elements_chain).toBe(
      'a.chip:attr__href="/destinations/aswan"href="/destinations/aswan"text="Aswan"',
    );
    expect(event.properties.query_length).toBe(4);
  });

  it("strips the page address from replay meta events inside $snapshot_data", () => {
    const event = scrubAnalyticsEvent({
      event: "$snapshot",
      properties: {
        $snapshot_data: [
          { type: 4, data: { href: "https://leal.world/trips?q=anna", width: 390 } },
        ],
      },
    });
    expect(JSON.stringify(event)).not.toContain("anna");
  });

  // Review 06a: heatmap events key their data by the page address, which a value only scrub skips.
  it("strips the page address used as an object key, and merges keys that collapse", () => {
    const event = scrubAnalyticsEvent({
      event: "$$heatmap",
      properties: {
        $heatmap_data: {
          "https://leal.world/trips?q=anna&sort=newest": [{ x: 1, y: 2, type: "click" }],
          "https://leal.world/trips?sort=newest": [{ x: 3, y: 4, type: "click" }],
          "https://leal.world/bookings/BK-7KQ2MX?token=secret-token": [
            { x: 5, y: 6, type: "click" },
          ],
        },
      },
    });
    expect(JSON.stringify(event)).not.toContain("anna");
    expect(JSON.stringify(event)).not.toContain("secret-token");
    const data = event.properties.$heatmap_data;
    expect(Object.keys(data)).toEqual([
      "https://leal.world/trips?sort=newest",
      "https://leal.world/bookings/BK-7KQ2MX",
    ]);
    expect(data["https://leal.world/trips?sort=newest"]).toHaveLength(2);
  });

  it("returns an event without addresses unchanged", () => {
    const event = { event: "homepage_viewed", properties: { locale: "en" } };
    expect(scrubAnalyticsEvent(event)).toEqual(event);
  });
});
