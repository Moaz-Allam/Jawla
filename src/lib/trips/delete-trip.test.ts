import { beforeEach, describe, expect, it, vi } from "vitest";

// Security review 2026-12-11: deleting a trip removes its files through the server's storage door,
// and only after the caller's own delete (row level security) returned the row. Spec 0027: the door
// asks the database to release the folder, which it does only once the trip row is gone (pgTAP 177).

const TRIP = "c0000000-0000-4000-8000-000000000001";
let role: "admin" | "agency" = "agency";
let deleted: { id: string }[] = [{ id: TRIP }];

function sessionClient() {
  const chain = {
    delete: () => chain,
    eq: () => chain,
    select: async () => ({ data: deleted, error: null }),
  };
  return { from: () => chain };
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/seo/indexnow", () => ({ pingIndexNow: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/auth/session", () => ({
  requireListingEditor: async () => ({
    ok: true,
    staff: { userId: "u1", role, agency: role === "agency" ? { id: "a1" } : null },
    supabase: sessionClient(),
  }),
}));
// Sentry JAWLA-5: a deleted draft sends the caller to their own trip list from the server.
const redirect = vi.fn((target: { href: string; locale: string }) => {
  throw new Error(`redirect ${target.locale}:${target.href}`);
});
vi.mock("@/i18n/navigation", () => ({ redirect }));
const releaseTripFolder = vi.fn(async (tripId: string) => {
  void tripId;
});
vi.mock("@/lib/media/server", () => ({ releaseTripFolder }));

const { deleteTrip } = await import("./actions");

function form() {
  const data = new FormData();
  data.set("id", TRIP);
  data.set("confirm", "yes");
  return data;
}

beforeEach(() => {
  releaseTripFolder.mockClear();
  redirect.mockClear();
  deleted = [{ id: TRIP }];
});

describe("deleteTrip", () => {
  it("removes an agency's draft files through the server's storage door", async () => {
    role = "agency";
    await expect(deleteTrip(null, form())).rejects.toThrow("redirect en:/portal/trips");
    expect(releaseTripFolder).toHaveBeenCalledWith(TRIP);
  });

  it("removes an admin's deleted trip files the same way", async () => {
    role = "admin";
    await expect(deleteTrip(null, form())).rejects.toThrow("redirect en:/admin/trips");
    expect(releaseTripFolder).toHaveBeenCalledWith(TRIP);
  });

  it("never reaches the storage door when the caller's own delete found nothing", async () => {
    role = "agency";
    deleted = [];
    expect(await deleteTrip(null, form())).toEqual({ ok: false, code: "not_found" });
    expect(releaseTripFolder).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
