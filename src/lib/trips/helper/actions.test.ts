import { beforeEach, describe, expect, it, vi } from "vitest";
import fixture from "@/lib/trips/standard/options.fixture.json";

// Who may have a text read, how often, and what leaves the server (spec 0038 AC-9, AC-11, AC-12).

const TRIP = "0b0f9a52-6f0e-4c0b-9d0e-3f7f5a3f1c11";
const AGENCY = "7b0f9a52-6f0e-4c0b-9d0e-3f7f5a3f1c22";
let staff: { role: string; agency: { id: string } | null };
let signedIn: boolean;
let form: Record<string, unknown> | null;
let limited: string[];
const consume = vi.fn(async (_client: unknown, key: string) =>
  limited.some((part) => key.includes(part))
    ? { ok: false as const, retryAfterSeconds: 60 }
    : { ok: true as const },
);
const ask = vi.fn();
const ready = vi.fn(() => true);
const info = vi.fn();

vi.mock("@/lib/auth/session", () => ({
  requireListingEditor: async () =>
    signedIn ? { ok: true, staff, supabase: {} } : { ok: false, code: "unauthorized" },
}));
vi.mock("@/lib/bookings/rate-limit", () => ({ consumeRateLimit: consume }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/trips/standard/load", () => ({
  loadTripForm: async () => form,
  loadTripOptions: async () => ({ options: fixture, destinationIds: new Map() }),
}));
vi.mock("@/lib/ai", () => ({ aiReady: ready, askForJson: ask }));
vi.mock("@/lib/observability/logger", () => ({ logger: { info, warn: info } }));

const { readTripText } = await import("./actions");
const text = "We leave Dahab at 8:00 AM. Call 0100 123 4567 for more.";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TRIP_HELPER", "on");
  staff = { role: "agency", agency: { id: AGENCY } };
  signedIn = true;
  form = { id: TRIP, agencyId: AGENCY, status: "draft", answers: { destination: "dahab" } };
  limited = [];
  ready.mockReturnValue(true);
  ask.mockImplementation(async (request: { name: string }) => ({
    ok: true,
    neurons: 90,
    value:
      request.name === "answers" ? { start: { q: "We leave Dahab at 8:00 AM", v: "08:00" } } : {},
  }));
});

describe("readTripText", () => {
  it("answers with proposals, without the phone number leaving", async () => {
    const result = await readTripText({ tripId: TRIP, text });
    expect(result).toMatchObject({ ok: true, data: { unclear: [] } });
    expect(result.ok && result.data.proposals.map((item) => item.key)).toEqual(["start"]);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(ask.mock.calls)).not.toContain("4567");
    expect(consume.mock.calls.map(([, key]) => key)).toEqual([
      `trip-helper:${AGENCY}`,
      "trip-helper:everyone",
    ]);
  });

  it("logs counts, never the text", async () => {
    await readTripText({ tripId: TRIP, text });
    expect(info).toHaveBeenCalledWith("trip_helper.read", {
      tripId: TRIP,
      found: 1,
      unclear: 0,
      missed: null,
      neurons: 180,
    });
  });

  it.each([
    ["a visitor", () => void (signedIn = false), "unauthorized"],
    ["the switch off", () => void vi.stubEnv("TRIP_HELPER", ""), "helper_off"],
    [
      "an agency while only admins try it",
      () => void vi.stubEnv("TRIP_HELPER", "admin"),
      "helper_off",
    ],
    ["a trip this login cannot see", () => void (form = null), "not_found"],
    ["another agency's trip", () => void (form = { ...form, agencyId: TRIP }), "not_found"],
    ["a trip that went live", () => void (form = { ...form, status: "published" }), "helper_live"],
    [
      "a trip that was live before",
      () => void (form = { ...form, status: "unpublished" }),
      "helper_live",
    ],
    ["no AI set up", () => void ready.mockReturnValue(false), "helper_off"],
    ["the agency's own limit", () => void (limited = [AGENCY]), "helper_limit"],
    ["the limit for everyone", () => void (limited = ["everyone"]), "helper_used_up"],
  ])("refuses %s before anything is sent", async (_label, arrange, code) => {
    arrange();
    expect(await readTripText({ tripId: TRIP, text })).toEqual({ ok: false, code });
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ["too short", "hi"],
    ["only spaces", " ".repeat(200)],
    ["too long", "a".repeat(6001)],
    ["long once it is written out", "\uFDFA".repeat(6000)],
    ["not text", { a: 1 }],
  ])("refuses a text that is %s", async (_label, value) => {
    expect(await readTripText({ tripId: TRIP, text: value })).toEqual({
      ok: false,
      code: "helper_text",
    });
    expect(consume).not.toHaveBeenCalled();
  });

  it("lets an admin read any agency's draft", async () => {
    staff = { role: "admin", agency: null };
    vi.stubEnv("TRIP_HELPER", "admin");
    expect(await readTripText({ tripId: TRIP, text })).toMatchObject({ ok: true });
  });

  it("reads only the half that failed when it is tried again", async () => {
    expect(await readTripText({ tripId: TRIP, text, only: "answers" })).toMatchObject({
      ok: true,
      data: { missed: null },
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0]![0]).toMatchObject({ name: "answers" });
    expect(await readTripText({ tripId: TRIP, text, only: "all" })).toMatchObject({ ok: false });
  });

  it("shows one half when the other failed, and says why when both did", async () => {
    ask.mockResolvedValueOnce({ ok: false, reason: "failed" });
    expect(await readTripText({ tripId: TRIP, text })).toMatchObject({
      ok: true,
      data: { missed: "answers" },
    });
    ask.mockResolvedValue({ ok: false, reason: "used_up" });
    expect(await readTripText({ tripId: TRIP, text })).toEqual({
      ok: false,
      code: "helper_used_up",
    });
    ask.mockResolvedValue({ ok: false, reason: "failed" });
    expect(await readTripText({ tripId: TRIP, text })).toEqual({
      ok: false,
      code: "helper_failed",
    });
  });
});
