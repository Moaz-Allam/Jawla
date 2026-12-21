import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateTripInput } from "@/lib/trips/schemas";

// Spec 0018 AC-15, AC-16 (slice review 0018 M3): which admin actions announce which public pages.
// The Supabase client is a fake query builder: each table answers a read (`maybeSingle`), a plain
// select, or an update with the result the test sets.

type Result = { data?: unknown; error?: { code: string; message: string } | null; count?: number };
let results: Record<string, Result> = {};

function builder(table: string) {
  let op: "select" | "update" = "select";
  const chain = {
    select: () => chain,
    update: () => {
      op = "update";
      return chain;
    },
    eq: () => chain,
    maybeSingle: async () => results[`${table}:read`] ?? { data: null, error: null },
    then: (resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(results[`${table}:${op}`] ?? { data: [], error: null }).then(resolve, reject),
  };
  return chain;
}

const supabase = { from: (table: string) => builder(table) };
const pingIndexNow = vi.fn<(paths: readonly string[]) => void>();

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({
  requireAdmin: async () => ({ ok: true, staff: { userId: "a1", role: "admin" }, supabase }),
  requireListingEditor: async () => ({
    ok: true,
    staff: { userId: "a1", role: "admin" },
    supabase,
  }),
}));
vi.mock("@/lib/observability/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/seo/indexnow", () => ({ pingIndexNow: (paths: string[]) => pingIndexNow(paths) }));
vi.mock("@/lib/auth/access-sync", () => ({ syncAccessBans: async () => true }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const { setTripStatus, updateTrip } = await import("@/lib/trips/actions");
const { setAgencyDisabled } = await import("@/lib/admin/actions");

const TRIP = "c0000000-0000-4000-8000-000000000001";
const DEST = "f0000000-0000-4000-8000-000000000001";
const AGENCY = "a0000000-0000-4000-8000-000000000001";

const pages = (status: string, destination = "dahab") => ({
  status,
  slug: "reef-day",
  destination: { slug: destination },
  agency: { slug: "nile-tours" },
});

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

/** A complete editor save (every publish requirement present). */
const editorInput: UpdateTripInput = {
  id: TRIP,
  title: "Reef day",
  slug: "reef-day",
  destinationId: DEST,
  summary: "Snorkel the reef.",
  description: "A long day on the reef.",
  titleAr: "",
  summaryAr: "",
  descriptionAr: "",
  pricePerPersonEgp: "1500",
  duration: { mode: "hours", hours: "8" },
  inclusions: {
    transport: "",
    guide: "",
    meals: "",
    accommodation: "",
    equipment: "",
    entry_tickets: "",
  },
  includedOther: [],
  notIncludedOther: [],
  notes: [],
  itinerary: [],
  extraCosts: [],
  pickupArea: "Lighthouse",
  pickupInstructions: "",
  departureLocation: "",
  transportToDestination: "",
  transportAtDestination: "",
  meetingPointMapUrl: "",
  audience: [],
  minAge: "",
  isFeatured: false,
  unlimitedSeats: false,
};

beforeEach(() => {
  results = {};
  pingIndexNow.mockReset();
});

describe("setTripStatus", () => {
  it("announces the trip, destination, and agency pages on a publish and an unpublish", async () => {
    for (const status of ["published", "unpublished"]) {
      pingIndexNow.mockClear();
      results["trips:update"] = { data: [pages(status)], error: null };
      const result = await setTripStatus(null, form({ id: TRIP, status }));
      expect(result).toEqual({ ok: true, data: { status } });
      expect(pingIndexNow).toHaveBeenCalledExactlyOnceWith([
        "/trips/reef-day",
        "/destinations/dahab",
        "/agencies/nile-tours",
      ]);
    }
  });

  it("announces nothing when the database refuses or the trip is not found", async () => {
    results["trips:update"] = {
      data: null,
      error: { code: "P0001", message: "invalid_transition" },
    };
    expect(await setTripStatus(null, form({ id: TRIP, status: "published" }))).toEqual({
      ok: false,
      code: "invalid_transition",
    });
    results["trips:update"] = { data: [], error: null };
    expect(await setTripStatus(null, form({ id: TRIP, status: "published" }))).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(pingIndexNow).not.toHaveBeenCalled();
  });

  it("announces nothing when the trip already had that status (security review 2026-12-11)", async () => {
    results["trips:read"] = { data: { status: "published" }, error: null };
    results["trips:update"] = { data: [pages("published")], error: null };
    expect(await setTripStatus(null, form({ id: TRIP, status: "published" }))).toEqual({
      ok: true,
      data: { status: "published" },
    });
    expect(pingIndexNow).not.toHaveBeenCalled();
  });

  it("still succeeds when the ping itself throws (AC-16)", async () => {
    pingIndexNow.mockImplementation(() => {
      throw new Error("boom");
    });
    results["trips:update"] = { data: [pages("published")], error: null };
    expect(await setTripStatus(null, form({ id: TRIP, status: "published" }))).toEqual({
      ok: true,
      data: { status: "published" },
    });
  });
});

describe("updateTrip", () => {
  it("announces nothing for a saved draft", async () => {
    results["trips:read"] = {
      data: {
        slug: "reef-day",
        status: "draft",
        first_published_at: null,
        destination: { slug: "dahab" },
      },
      error: null,
    };
    results["trips:update"] = { data: [pages("draft")], error: null };
    expect(await updateTrip(editorInput)).toEqual({ ok: true, data: undefined });
    expect(pingIndexNow).not.toHaveBeenCalled();
  });

  it("announces a published trip's pages after a save", async () => {
    results["trips:read"] = {
      data: {
        slug: "reef-day",
        status: "published",
        first_published_at: "2026-11-20T10:00:00Z",
        destination: { slug: "dahab" },
      },
      error: null,
    };
    results["trip_media:select"] = { count: 1, error: null };
    results["trips:update"] = { data: [pages("published")], error: null };
    expect(await updateTrip(editorInput)).toEqual({ ok: true, data: undefined });
    expect(pingIndexNow).toHaveBeenCalledExactlyOnceWith([
      "/trips/reef-day",
      "/destinations/dahab",
      "/agencies/nile-tours",
    ]);
  });

  it("also announces the destination a published trip moved away from", async () => {
    results["trips:read"] = {
      data: {
        slug: "reef-day",
        status: "published",
        first_published_at: "2026-11-20T10:00:00Z",
        destination: { slug: "hurghada" },
      },
      error: null,
    };
    results["trip_media:select"] = { count: 1, error: null };
    results["trips:update"] = { data: [pages("published", "dahab")], error: null };
    await updateTrip(editorInput);
    expect(pingIndexNow).toHaveBeenCalledExactlyOnceWith([
      "/trips/reef-day",
      "/destinations/dahab",
      "/agencies/nile-tours",
      "/destinations/hurghada",
    ]);
  });

  it("announces nothing when the save is refused", async () => {
    results["trips:read"] = {
      data: {
        slug: "reef-day",
        status: "draft",
        first_published_at: null,
        destination: { slug: "dahab" },
      },
      error: null,
    };
    results["trips:update"] = {
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "trips_slug_key"',
      },
    };
    expect(await updateTrip(editorInput)).toEqual({ ok: false, code: "slug_taken" });
    expect(pingIndexNow).not.toHaveBeenCalled();
  });
});

describe("setAgencyDisabled", () => {
  const changed = {
    slug: "nile-tours",
    trips: [
      { slug: "reef-day", status: "published" },
      { slug: "secret-draft", status: "draft" },
      { slug: "old-trip", status: "unpublished" },
    ],
  };

  it("announces the agency page and only its published trips when the state changes", async () => {
    results["agencies:read"] = { data: { id: AGENCY, disabled_at: null, login: [] }, error: null };
    results["agencies:update"] = { data: [changed], error: null };
    const result = await setAgencyDisabled(
      null,
      form({ id: AGENCY, disabled: "true", reason: "Paused", confirm: "yes" }),
    );
    expect(result).toEqual({ ok: true, data: { disabled: true } });
    expect(pingIndexNow).toHaveBeenCalledExactlyOnceWith([
      "/agencies/nile-tours",
      "/trips/reef-day",
    ]);
  });

  it("announces on enable too", async () => {
    results["agencies:read"] = {
      data: { id: AGENCY, disabled_at: "2026-12-01T00:00:00Z", login: [] },
      error: null,
    };
    results["agencies:update"] = { data: [changed], error: null };
    await setAgencyDisabled(null, form({ id: AGENCY, disabled: "false" }));
    expect(pingIndexNow).toHaveBeenCalledExactlyOnceWith([
      "/agencies/nile-tours",
      "/trips/reef-day",
    ]);
  });

  it("announces nothing when the agency is already in that state, or the change is refused", async () => {
    results["agencies:read"] = { data: { id: AGENCY, disabled_at: null, login: [] }, error: null };
    await setAgencyDisabled(null, form({ id: AGENCY, disabled: "false" }));
    results["agencies:update"] = {
      data: null,
      error: { code: "P0001", message: "verification_suspended" },
    };
    await setAgencyDisabled(
      null,
      form({ id: AGENCY, disabled: "true", reason: "Paused", confirm: "yes" }),
    );
    expect(pingIndexNow).not.toHaveBeenCalled();
  });
});
