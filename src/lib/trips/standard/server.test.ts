import { beforeEach, describe, expect, it, vi } from "vitest";
import exampleFile from "../../../../scripts/trip-grader/trips/example-complete.json";
import { type Answers, answersSchema } from "./answers";
import type { TripOptions } from "./lists";
import type { TripForm } from "./load";
import optionsFixture from "./options.fixture.json";
import { photoSubject } from "./photos";
import { photoBoxes } from "./questions";
import { upgradeAnswers } from "./upgrade";

// Spec 0031, the review fixes: what the server does around the database. A trip goes live from exactly
// the answers that were checked, a refusal nobody was there to read is kept for the agency, and an
// approval belongs to the file and the plan the admin saw. The database's own rules: pgTAP 195 and 196.

const TRIP = "c0000000-0000-4000-8000-000000000001";
const MEDIA = "e0000000-0000-4000-8000-000000000001";
const VERSION = "2026-12-28T10:00:00+00:00";
const options = optionsFixture as TripOptions;
// Spec 0040: the example as the form reads it now, a plan of days.
const answers = upgradeAnswers(answersSchema.parse(exampleFile.answers));

type Call = { table: string; op: string; values?: unknown; filters: [string, unknown][] };
type Reply = { data?: unknown; error?: { code: string; message?: string } | null };
let calls: Call[] = [];
let replies: Record<string, Reply[]> = {};
const queue = (key: string, ...items: Reply[]) =>
  (replies[key] = [...(replies[key] ?? []), ...items]);

/** Records every query and answers it from `replies["<table>.<op>"]`; no rows when there is none. */
const supabase = {
  from(table: string) {
    const call: Call = { table, op: "select", filters: [] };
    calls.push(call);
    const reply = () => {
      const next = replies[`${table}.${call.op}`]?.shift();
      return { data: next?.data ?? [], error: next?.error ?? null };
    };
    const query: Record<string, unknown> = {
      then: (done: (value: unknown) => unknown) => Promise.resolve(reply()).then(done),
      select: () => query,
      order: () => query,
      single: async () => reply(),
      maybeSingle: async () => {
        const { data, error } = reply();
        return { data: Array.isArray(data) ? (data[0] ?? null) : data, error };
      },
    };
    for (const op of ["insert", "update", "delete"]) {
      query[op] = (values?: unknown) => {
        Object.assign(call, { op, values });
        return query;
      };
    }
    for (const filter of ["eq", "neq", "gt", "in"]) {
      query[filter] = (column: string, value: unknown) => {
        call.filters.push([`${filter} ${column}`, value]);
        return query;
      };
    }
    return query;
  },
};

let role: "admin" | "agency" = "agency";
let form: TripForm;
let payout: object | null = { method: "bank" };
const rpc = vi.fn<(name: string, args: Record<string, unknown>) => Promise<Reply>>();
const removed = vi.fn();

const staff = () => ({ ok: true, staff: { userId: "u1", role, agency: { id: "a1" } }, supabase });
vi.mock("@/lib/auth/session", () => ({
  requireListingEditor: async () => staff(),
  requireAdmin: async () => (role === "admin" ? staff() : { ok: false, code: "forbidden" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/cache/public-pages", () => ({ revalidatePublicPages: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/payouts/queries", () => ({ payoutDetailsOf: async () => payout }));
vi.mock("@/lib/seo/indexnow-pages", () => ({ pingTripPagesById: vi.fn() }));
vi.mock("@/lib/media/server", () => ({
  removeMediaFiles: async (_: unknown, paths: string[]) => removed(paths),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("./load", () => ({
  loadTripForm: async () => form,
  loadTripOptions: async () => ({ options, destinationIds: new Map([["fayoum", "d1"]]) }),
}));

const { reviewTripMedia, saveTripDraft, submitTripForm } = await import("./actions");
const { publishIfReady } = await import("./publish");

// Spec 0040: a box for the cover and each day; the first day takes more until there are 6.
const slots = (() => {
  const boxes = [...photoBoxes(answers)];
  while (boxes.length < 6) boxes.push("day_1");
  return boxes;
})();
const photos = (over: Partial<TripForm["media"][number]> = {}): TripForm["media"] =>
  slots.map((slot, index) => ({
    id: `m${index}`,
    kind: "photo",
    slot,
    review: "approved",
    rejectReason: null,
    path: `trips/${slot}.jpg`,
    posterPath: null,
    width: 1600,
    height: 1000,
    approvedFor: photoSubject(answers, slot),
    onPage: false,
    ...over,
  }));
const sent = (over: Partial<TripForm> = {}): TripForm => ({
  id: TRIP,
  slug: "new-trip",
  title: "New trip",
  status: "draft",
  agencyId: "a1",
  standard: true,
  hiddenByAdmin: false,
  live: null,
  answers,
  version: VERSION,
  submittedAt: "2026-12-28T10:05:00+00:00",
  submittedBy: "u1",
  heldBack: null,
  media: photos(),
  ...over,
});
const updates = (table: string) => calls.filter((c) => c.table === table && c.op === "update");

beforeEach(() => {
  calls = [];
  replies = {};
  role = "agency";
  payout = { method: "bank" };
  form = sent();
  removed.mockClear();
  rpc.mockReset().mockResolvedValue({ data: { slug: "from-cairo" }, error: null });
});

describe("publishIfReady", () => {
  it("publishes a waiting trip from the answers it read, and no newer ones", async () => {
    expect(await publishIfReady(supabase as never, TRIP)).toMatchObject({ ok: true });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_user_id: "u1", p_draft_version: VERSION });
  });

  it("leaves a trip alone that was not sent, or still lacks a photo", async () => {
    form = sent({ submittedAt: null });
    expect(await publishIfReady(supabase as never, TRIP)).toBeNull();
    form = sent({ media: photos().slice(1) });
    expect(await publishIfReady(supabase as never, TRIP)).toBeNull();
    // Approved for a plan the trip no longer has.
    form = sent({ media: photos({ approvedFor: ["place:blue_hole"] }) });
    expect(await publishIfReady(supabase as never, TRIP)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("keeps a refusal on the draft and takes the trip out of the line", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "payout_details_required" },
    });
    expect(await publishIfReady(supabase as never, TRIP)).toMatchObject({
      ok: false,
      code: "payout_details_required",
    });
    expect(updates("trip_drafts")).toEqual([
      expect.objectContaining({
        values: {
          submitted_at: null,
          held_back: expect.objectContaining({ code: "payout_details_required" }),
        },
        filters: [
          ["eq trip_id", TRIP],
          ["eq updated_at", VERSION],
        ],
      }),
    ]);
  });

  it("does the same when the database fails, instead of failing the photo's approval", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    expect(await publishIfReady(supabase as never, TRIP)).toEqual({
      ok: false,
      code: "unexpected",
    });
    expect(updates("trip_drafts")[0]!.values).toMatchObject({ held_back: { code: "unexpected" } });
  });

  it("says nothing when an answer changed meanwhile: that trip is not in the line any more", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "draft_changed" } });
    expect(await publishIfReady(supabase as never, TRIP)).toBeNull();
    expect(updates("trip_drafts")).toEqual([]);
  });

  it("is still live when an old photo could not be removed", async () => {
    queue("trip_media.select", { error: { code: "57014" } });
    expect(await publishIfReady(supabase as never, TRIP)).toMatchObject({ ok: true });
  });

  it("removes what the new page replaced, and keeps a waiting photo", async () => {
    queue("trip_media.select", {
      data: [
        { id: "old", slot: null, review: "approved", on_page: false },
        { id: "was", slot: "cover", review: "approved", on_page: false },
        { id: "now", slot: "cover", review: "approved", on_page: true },
        { id: "next", slot: "cover", review: "pending", on_page: false },
        { id: "extra", slot: "more", review: "approved", on_page: false },
        // Spec 0040: a day holds several photos, so a new one replaces none.
        { id: "day", slot: "day_1", review: "approved", on_page: true },
        { id: "another", slot: "day_1", review: "approved", on_page: false },
      ],
    });
    queue("trip_media.delete", { data: [{ storage_path: "a.jpg" }, { storage_path: "b.jpg" }] });
    await publishIfReady(supabase as never, TRIP);
    const gone = calls.find((call) => call.op === "delete");
    expect(gone?.filters).toEqual([["in id", ["old", "was"]]]);
    expect(removed).toHaveBeenCalledWith(["a.jpg", "b.jpg"]);
  });
});

describe("submitTripForm", () => {
  const submit = () => submitTripForm({ tripId: TRIP, version: VERSION });
  const waiting = () => sent({ media: photos({ review: "pending" }), submittedAt: null });

  it("sends only the answers that were checked", async () => {
    form = waiting();
    queue("trip_drafts.update", { data: [{ trip_id: TRIP }] });
    expect(await submit()).toEqual({ ok: true, data: { outcome: "waiting" } });
    expect(updates("trip_drafts")[0]!.filters).toContainEqual(["eq updated_at", VERSION]);

    // Another window saved in between: no row matched.
    form = waiting();
    queue("trip_drafts.update", { data: [] });
    expect(await submit()).toEqual({ ok: false, code: "draft_changed" });
  });

  it("goes live at once when the last photo passed while it was being sent", async () => {
    form = waiting();
    const all = photos();
    queue("trip_drafts.update", {
      get data() {
        form = sent({ media: all });
        return [{ trip_id: TRIP }];
      },
    });
    expect(await submit()).toEqual({ ok: true, data: { outcome: "live" } });
  });

  it("says now what would stop the trip later", async () => {
    const date = { departs_at: "2027-03-01T06:00:00+00:00", allocated_seats: 10 };
    const none = { adult_price_piasters: null, child_price_piasters: null };
    form = waiting();
    payout = null;
    expect(await submit()).toEqual({ ok: false, code: "payout_details_required" });
    // Only the agency can fill them in, so they do not stop an admin.
    role = "admin";
    queue("trip_drafts.update", { data: [{ trip_id: TRIP }] });
    expect(await submit()).toMatchObject({ ok: true });

    role = "agency";
    payout = {};
    queue("departures.select", { data: [{ ...date, ...none, allocated_seats: 40 }] });
    expect(await submit()).toEqual({
      ok: false,
      code: "group_below_dates",
      detail: { date: "2027-03-01", seats: 40 },
    });
    queue("departures.select", { data: [{ ...date, ...none, adult_price_piasters: 100 }] });
    expect(await submit()).toMatchObject({ code: "date_price_conflict" });
  });
});

describe("saveTripDraft", () => {
  const save = (more: Answers = {}) =>
    saveTripDraft({ tripId: TRIP, answers: { ...answers, ...more }, version: VERSION });

  it("goes on when the same answers are stored already, and never overwrites others", async () => {
    // jsonb gives the keys back in its own order.
    const stored = Object.fromEntries(Object.entries(answers).reverse());
    queue("trip_drafts.select", { data: { answers: stored, updated_at: "later" } });
    expect(await save()).toEqual({ ok: true, data: { version: "later" } });
    queue("trip_drafts.select", { data: { answers: stored, updated_at: "later" } });
    expect(await save({ price: 999 })).toEqual({ ok: false, code: "draft_changed" });
  });
});

describe("reviewTripMedia", () => {
  const approve = {
    mediaId: MEDIA,
    path: "trips/cover.jpg",
    decision: "approved",
    approvedFor: ["place:magic_lake"],
  };
  const row = (over = {}) => ({
    id: MEDIA,
    trip_id: TRIP,
    slot: "cover",
    on_page: false,
    trip: { status: "published" },
    ...over,
  });
  beforeEach(() => {
    role = "admin";
    form = sent({ submittedAt: null });
  });

  it("approves the file the admin saw, for the plan they saw", async () => {
    queue("trip_media.update", { data: [row()] });
    expect(await reviewTripMedia(approve)).toMatchObject({ ok: true });
    expect(updates("trip_media")[0]).toMatchObject({
      values: { review: "approved", reject_reason: null, approved_for: ["place:magic_lake"] },
      filters: [
        ["eq id", MEDIA],
        ["eq storage_path", "trips/cover.jpg"],
      ],
    });
  });

  it("is told when that photo is gone or was replaced", async () => {
    queue("trip_media.update", { data: [] });
    expect(await reviewTripMedia(approve)).toEqual({ ok: false, code: "not_found" });
  });

  it("needs to know what the photo was approved for", async () => {
    for (const approvedFor of [undefined, [], ["anything"], ["place:<b>"]]) {
      expect(await reviewTripMedia({ ...approve, approvedFor })).toEqual({
        ok: false,
        code: "invalid_input",
      });
    }
    role = "agency";
    expect(await reviewTripMedia(approve)).toEqual({ ok: false, code: "forbidden" });
    expect(calls).toEqual([]);
  });

  it("leaves the live page its photo until the new plan is published", async () => {
    queue("trip_media.update", { data: [row()] });
    await reviewTripMedia(approve);
    const kept = calls.find((call) => call.op === "delete")!;
    expect(kept.filters).toContainEqual(["eq on_page", false]);

    calls = [];
    queue("trip_media.update", { data: [row({ on_page: true })] });
    await reviewTripMedia(approve);
    const replaced = calls.find((call) => call.op === "delete")!;
    expect(replaced.filters).not.toContainEqual(["eq on_page", false]);
  });

  it("tells the admin why the trip did not go live", async () => {
    form = sent();
    queue("trip_media.update", { data: [row()] });
    rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "trip_hidden_by_admin" },
    });
    expect(await reviewTripMedia(approve)).toMatchObject({
      ok: true,
      data: { published: false, refused: { code: "trip_hidden_by_admin" } },
    });
  });
});
