import { describe, expect, it } from "vitest";
import { stripSensitiveParams } from "@/lib/observability/pii";
import { bookingStatusKey, bookingStatusTone } from "./labels";
import {
  bookingsQuery,
  hasBookingFilters,
  normalizeReference,
  parseBookingParams,
  parseTripPageParams,
  parseUuid,
  tripPageQuery,
} from "./params";
import { parseSeatsInput, setSeatsSchema } from "./schemas";

// Spec 0007: the pure pieces behind the portal's lists, filters, and seat editor.

const TRIP = "c0000000-0000-4000-8000-000000000701";
const DEPARTURE = "f0000000-0000-4000-8000-000000000701";

describe("booking reference search (AC-8)", () => {
  it("trims, uppercases, and adds BK- when missing", () => {
    expect(normalizeReference(" bk-prt001 ")).toEqual({ kind: "exact", reference: "BK-PRT001" });
    expect(normalizeReference("prt001")).toEqual({ kind: "exact", reference: "BK-PRT001" });
    expect(normalizeReference(["PRT001", "other"])).toEqual({
      kind: "exact",
      reference: "BK-PRT001",
    });
  });

  it("treats anything that is not a reference as a search with no match, never as no search", () => {
    expect(normalizeReference("BK-POR001")).toEqual({ kind: "invalid", typed: "BK-POR001" });
    expect(normalizeReference("12345")).toEqual({ kind: "invalid", typed: "12345" });
    expect(normalizeReference("BK-PRT0011")).toEqual({ kind: "invalid", typed: "BK-PRT0011" });
    expect(normalizeReference("   ")).toEqual({ kind: "none" });
    expect(normalizeReference(undefined)).toEqual({ kind: "none" });
  });
});

describe("portal URL state (AC-5, AC-8)", () => {
  it("reads the trip page's view and page", () => {
    expect(parseTripPageParams({ view: "past", page: "2" })).toEqual({ view: "past", page: 2 });
    expect(parseTripPageParams({ view: "everything", page: "0" })).toEqual({
      view: "upcoming",
      page: 1,
    });
    expect(tripPageQuery({ view: "past", page: 3 })).toBe("?view=past&page=3");
    expect(tripPageQuery({ view: "upcoming", page: 1 })).toBe("");
  });

  it("keeps valid uuids only, lowercased", () => {
    expect(parseUuid(TRIP.toUpperCase())).toBe(TRIP);
    expect(parseUuid("not-a-uuid")).toBeNull();
    expect(parseUuid(undefined)).toBeNull();
  });

  it("drops invalid filters and lets a departure override when and trip", () => {
    expect(parseBookingParams({ when: "soon", trip: "x", page: "1e3" })).toEqual({
      when: "upcoming",
      trip: null,
      departure: null,
      ref: { kind: "none" },
      page: 1,
    });
    const withDeparture = parseBookingParams({ when: "past", trip: TRIP, departure: DEPARTURE });
    expect(withDeparture.trip).toBeNull();
    expect(withDeparture.departure).toBe(DEPARTURE);
    expect(bookingsQuery(withDeparture)).toBe(`?departure=${DEPARTURE}`);
  });

  it("builds tidy links and knows when a filter is set", () => {
    const filters = parseBookingParams({ when: "past", trip: TRIP, ref: "prt001", page: "2" });
    expect(bookingsQuery(filters)).toBe(`?when=past&trip=${TRIP}&ref=BK-PRT001&page=2`);
    expect(hasBookingFilters(filters)).toBe(true);
    expect(hasBookingFilters(parseBookingParams({}))).toBe(false);
    expect(bookingsQuery(parseBookingParams({ ref: "BK-POR001" }))).toBe("?ref=BK-POR001");
  });
});

describe("status labels (AC-8)", () => {
  it("names each state a confirmed booking can be in", () => {
    expect(bookingStatusKey("CONFIRMED")).toBe("confirmed");
    expect(bookingStatusKey("CUSTOMER_CANCELLED")).toBe("cancelledByTourist");
    expect(bookingStatusKey("AGENCY_CANCELLED")).toBe("cancelledByAgency");
    expect(bookingStatusKey("ADMIN_CANCELLED")).toBe("cancelledByLeal");
    expect(bookingStatusKey("CHECKOUT_HOLD")).toBe("other");
    expect(bookingStatusTone("COMPLETED")).toBe("success");
    expect(bookingStatusTone("ADMIN_CANCELLED")).toBe("neutral");
  });
});

describe("the seat editor input (AC-6, AC-7)", () => {
  it("takes whole numbers from 0 to 500 only", () => {
    expect(parseSeatsInput(" 15 ")).toBe(15);
    expect(parseSeatsInput("0")).toBe(0);
    for (const bad of ["", "-1", "1.5", "501", "abc", "1e2"])
      expect(parseSeatsInput(bad), bad).toBeNull();
  });

  it("parses the action input with the same range", () => {
    expect(setSeatsSchema.safeParse({ departureId: DEPARTURE, seats: 500 }).success).toBe(true);
    const tooMany = setSeatsSchema.safeParse({ departureId: DEPARTURE, seats: 501 });
    expect(tooMany.success ? null : tooMany.error.issues[0]?.message).toBe("invalid_seats");
    const badId = setSeatsSchema.safeParse({ departureId: "x", seats: 1 });
    expect(badId.success ? null : badId.error.issues[0]?.message).toBe("not_found");
    const notObject = setSeatsSchema.safeParse(null);
    expect(notObject.success ? null : notObject.error.issues[0]?.message).toBe("invalid_seats");
  });
});

describe("a typed reference never reaches analytics addresses (AC-16)", () => {
  it("strips ref like the search text", () => {
    expect(stripSensitiveParams("/portal/bookings?ref=BK-PRT001&when=past")).toBe(
      "/portal/bookings?when=past",
    );
  });
});
