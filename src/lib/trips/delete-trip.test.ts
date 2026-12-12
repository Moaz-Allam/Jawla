import { beforeEach, describe, expect, it, vi } from "vitest";

// Security review 2026-12-11: an agency's storage policies stop seeing a trip's folder once the trip
// row is gone, so deleting its own draft removes the files through the server's storage door, and
// only after the agency's own delete (row level security) returned the row.

const TRIP = "c0000000-0000-4000-8000-000000000001";
let role: "admin" | "agency" = "agency";
let deleted: { id: string }[] = [{ id: TRIP }];

function storage() {
  const list = vi.fn(async () => ({
    data: [
      { id: "f1", name: "photo.jpg" },
      { id: null, name: "folder" },
    ],
    error: null,
  }));
  const remove = vi.fn(async () => ({ data: [], error: null }));
  return { list, remove, client: { storage: { from: () => ({ list, remove }) } } };
}

let own = storage();
let secret = storage();

function sessionClient() {
  const chain = {
    delete: () => chain,
    eq: () => chain,
    select: async () => ({ data: deleted, error: null }),
  };
  return { from: () => chain, storage: own.client.storage };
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
const createAdminClient = vi.fn(() => secret.client);
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => createAdminClient() }));

const { deleteTrip } = await import("./actions");

function form() {
  const data = new FormData();
  data.set("id", TRIP);
  data.set("confirm", "yes");
  return data;
}

beforeEach(() => {
  own = storage();
  secret = storage();
  createAdminClient.mockClear();
  redirect.mockClear();
  deleted = [{ id: TRIP }];
});

describe("deleteTrip", () => {
  it("removes an agency's draft files through the server's storage door", async () => {
    role = "agency";
    await expect(deleteTrip(null, form())).rejects.toThrow("redirect en:/portal/trips");
    expect(createAdminClient).toHaveBeenCalledOnce();
    expect(secret.remove).toHaveBeenCalledWith([`trips/${TRIP}/photo.jpg`]);
    expect(own.list).not.toHaveBeenCalled();
  });

  it("uses an admin's own session for the files", async () => {
    role = "admin";
    await expect(deleteTrip(null, form())).rejects.toThrow("redirect en:/admin/trips");
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(own.remove).toHaveBeenCalledWith([`trips/${TRIP}/photo.jpg`]);
  });

  it("never reaches the secret key when the agency's own delete found nothing", async () => {
    role = "agency";
    deleted = [];
    expect(await deleteTrip(null, form())).toEqual({ ok: false, code: "not_found" });
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
