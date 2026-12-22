import { beforeEach, describe, expect, it, vi } from "vitest";

// SEO and GEO plan §10: a date, photo, or agency profile change announces the public pages it shows
// on, only for a visible trip or an active agency, only where pings go out, and never throws.

vi.mock("server-only", () => ({}));
const pingIndexNow = vi.fn();
const shouldPing = vi.fn(() => true);
vi.mock("./indexnow", () => ({ pingIndexNow, shouldPing }));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn } }));

const { pingAgencyPageById, pingTripPagesById } = await import("./indexnow-pages");

type Row = Record<string, unknown> | null;

/** A client whose reads answer from the given rows per table; records what was asked. */
function client(rows: Record<string, Row | Error>) {
  const reads: string[] = [];
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => {
        reads.push(table);
        const row = rows[table];
        return row instanceof Error
          ? { data: null, error: { code: "XX000" } }
          : { data: row ?? null, error: null };
      },
    };
    return query;
  };
  return { supabase: { from } as never, reads };
}

const published = {
  slug: "dahab-snorkel",
  status: "published",
  destination: { slug: "dahab" },
  agency: { slug: "blue-sea", disabled_at: null },
};

beforeEach(() => {
  pingIndexNow.mockClear();
  warn.mockClear();
  shouldPing.mockReturnValue(true);
});

describe("pingTripPagesById", () => {
  it("announces the trip, its destination, and its agency for a published trip", async () => {
    const { supabase } = client({ trips: published });
    await pingTripPagesById(supabase, { tripId: "t1" });
    expect(pingIndexNow).toHaveBeenCalledWith([
      "/trips/dahab-snorkel",
      "/destinations/dahab",
      "/agencies/blue-sea",
    ]);
  });

  it("finds the trip from a departure", async () => {
    const { supabase, reads } = client({ departures: { trip_id: "t1" }, trips: published });
    await pingTripPagesById(supabase, { departureId: "d1" });
    expect(reads).toEqual(["departures", "trips"]);
    expect(pingIndexNow).toHaveBeenCalledTimes(1);
  });

  it("announces nothing for a draft or a disabled agency's trip", async () => {
    await pingTripPagesById(client({ trips: { ...published, status: "draft" } }).supabase, {
      tripId: "t1",
    });
    await pingTripPagesById(
      client({ trips: { ...published, agency: { slug: "x", disabled_at: "2026-12-01" } } })
        .supabase,
      { tripId: "t1" },
    );
    expect(pingIndexNow).not.toHaveBeenCalled();
  });

  it("reads nothing where pings do not go out (previews, local)", async () => {
    shouldPing.mockReturnValue(false);
    const { supabase, reads } = client({ trips: published });
    await pingTripPagesById(supabase, { tripId: "t1" });
    expect(reads).toEqual([]);
    expect(pingIndexNow).not.toHaveBeenCalled();
  });

  it("logs a failed read and never throws", async () => {
    const { supabase } = client({ trips: new Error("boom") });
    await expect(pingTripPagesById(supabase, { tripId: "t1" })).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith("IndexNow ping skipped", { reason: "Error" });
  });
});

describe("pingAgencyPageById", () => {
  it("announces an active agency's page only", async () => {
    await pingAgencyPageById(
      client({ agencies: { slug: "blue-sea", disabled_at: null } }).supabase,
      "a1",
    );
    await pingAgencyPageById(
      client({ agencies: { slug: "gone", disabled_at: "2026-12-01" } }).supabase,
      "a2",
    );
    expect(pingIndexNow).toHaveBeenCalledTimes(1);
    expect(pingIndexNow).toHaveBeenCalledWith(["/agencies/blue-sea"]);
  });
});
