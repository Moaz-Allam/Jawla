import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TripOptions } from "@/lib/trips/standard/lists";
import optionsFixture from "@/lib/trips/standard/options.fixture.json";
import { request, whole } from "./offer.fixture";

// Spec 0033 AC-8 to AC-11: the agency's actions. The offer is always the one the database says is the
// caller's, the page is written on the server from the saved answers, and nothing unfinished is sent.
// Who may do what is the database's (pgTAP 200); every guard is in src/lib/actions/guards.test.ts.

const REQUEST = "c0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000002";
const PHOTO = "e0000000-0000-4000-8000-00000000000";

type Reply = { data?: unknown; error?: { code: string; message: string } | null };
const photo = (n: number) => ({ id: `${PHOTO}${n}`, path: `p${n}.jpg`, width: 1600, height: 900 });
const offer = (change = {}) => ({
  ...{ id: OFFER, sent: false, draft: whole, draftVersion: 4, live: null, version: 0 },
  photos: [photo(1), photo(2), photo(3)],
  ...change,
});
let found: { request: typeof request; offer: ReturnType<typeof offer> | null } | null;
let reply: Reply;
const rpc = vi.fn(async (...args: unknown[]) => (void args, reply));
const adminRpc = vi.fn(async (...args: unknown[]) => (void args, reply));
const removeMediaFiles = vi.fn();
const removeCustomOfferFiles = vi.fn();
const confirmUploads = vi.fn();
const reserveUploads = vi.fn(async (_: unknown, files: { path: string }[]) => ({
  ok: true,
  data: files.map((file) => ({ ...file, url: "https://upload.test" })),
}));

vi.mock("@/lib/auth/session", () => ({
  requireStaff: async () => ({
    ok: true,
    staff: { userId: "u1", role: "agency" },
    supabase: { schema: () => ({ rpc }) },
  }),
}));
const redirect = vi.fn((to: unknown) => ({ to }));
vi.mock("@/i18n/navigation", () => ({ redirect }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: (work: () => void) => work() }));
vi.mock("@/lib/observability/logger", () => ({ logger: { info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ schema: () => ({ rpc: adminRpc }) }),
}));
vi.mock("@/lib/media/server", () => ({
  confirmUploads,
  removeCustomOfferFiles,
  removeMediaFiles,
  removeStaleUploads: vi.fn(),
  reserveUploads,
}));
vi.mock("@/lib/trips/standard/load", () => ({
  loadTripOptions: async () => ({ options: optionsFixture as TripOptions }),
}));
const emailOffers = vi.fn(async (id: string) => (void id, 1));
vi.mock("./emails", () => ({ emailOffers }));
vi.mock("./queries", () => ({ loadAgencyRequest: async () => found }));

const {
  addOfferPhoto,
  moveOfferPhoto,
  prepareOfferPhoto,
  removeOfferPhoto,
  saveOfferDraft,
  sendOffer,
  withdrawOffer,
} = await import("./offer-actions");

const refused = (message: string): Reply => ({ data: null, error: { code: "P0001", message } });

beforeEach(() => {
  vi.clearAllMocks();
  found = { request, offer: offer() };
  reply = { data: 1, error: null };
});

describe("saving", () => {
  it("starts the offer without a version and goes on with the last one", async () => {
    reply = { data: [{ offer_id: OFFER, draft_version: 1 }], error: null };
    expect(await saveOfferDraft({ requestId: REQUEST, answers: whole, version: null })).toEqual({
      ok: true,
      data: { version: 1 },
    });
    expect(rpc).toHaveBeenLastCalledWith("save_custom_offer_draft", {
      p_request_id: REQUEST,
      p_answers: whole,
    });
    await saveOfferDraft({ requestId: REQUEST, answers: whole, version: 1 });
    expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_draft_version: 1 });
  });

  it("takes only answers of the form", async () => {
    const answers = { ...whole, note: "call me" };
    expect(await saveOfferDraft({ requestId: REQUEST, answers, version: null })).toEqual({
      ok: false,
      code: "invalid_input",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes refusals on", async () => {
    reply = refused("draft_changed");
    expect(await saveOfferDraft({ requestId: REQUEST, answers: whole, version: 1 })).toMatchObject({
      ok: false,
      code: "draft_changed",
    });
  });
});

describe("sending", () => {
  const send = () => sendOffer({ requestId: REQUEST, version: 4 });

  it("writes both pages from the saved answers and names the caller", async () => {
    expect(await send()).toMatchObject({ ok: true });
    const [name, args] = adminRpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe("apply_custom_offer");
    expect(args).toMatchObject({
      p_user_id: "u1",
      p_offer_id: OFFER,
      p_draft_version: 4,
      p_answers: { priceBasis: "person", price: 5000, groupMax: 4, date: "2027-02-01" },
      p_page: { en: { people: "For your group: 4 travelers" }, ar: {} },
      p_fields: { price_per_person_piasters: 500_000 },
    });
    expect(emailOffers.mock.calls).toEqual([[REQUEST]]);
  });

  it("puts what the traveler fixed over an older draft", async () => {
    found = { request, offer: offer({ draft: { ...whole, groupMax: 40, nights: 9 } }) };
    await send();
    expect(adminRpc.mock.calls[0]?.[1]).toMatchObject({ p_answers: { groupMax: 4, nights: 2 } });
  });

  it("sends nothing unfinished, without photos, or of an older window", async () => {
    found = { request, offer: offer({ draft: { ...whole, own: undefined } }) };
    expect(await send()).toEqual({ ok: false, code: "offer_incomplete" });
    found = { request, offer: offer({ photos: [photo(1), photo(2)] }) };
    expect(await send()).toEqual({ ok: false, code: "photos_needed" });
    found = { request, offer: offer({ draftVersion: 5 }) };
    expect(await send()).toEqual({ ok: false, code: "draft_changed" });
    found = null;
    expect(await send()).toEqual({ ok: false, code: "request_closed" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(emailOffers).not.toHaveBeenCalled();
  });

  it("says what the database refused, in words for an offer", async () => {
    reply = refused("trip_form_incomplete");
    expect(await send()).toMatchObject({ ok: false, code: "offer_incomplete" });
    reply = refused("payout_details_required");
    expect(await send()).toMatchObject({ ok: false, code: "payout_details_required" });
    reply = refused("invalid_local_time");
    expect(await send()).toMatchObject({ detail: { date: "2027-02-01" } });
  });
});

describe("photos", () => {
  it("go into the offer's own folder, 8 at most", async () => {
    const prepared = await prepareOfferPhoto({ requestId: REQUEST, byteSize: 1000 });
    expect(prepared).toMatchObject({
      ok: true,
      data: {
        file: { path: expect.stringMatching(new RegExp(`^trips/${OFFER}/[0-9a-f-]+\\.jpg$`)) },
      },
    });
    found = { request, offer: offer({ photos: [1, 2, 3, 4, 5, 6, 7, 8].map(photo) }) };
    expect(await prepareOfferPhoto({ requestId: REQUEST, byteSize: 1000 })).toEqual({
      ok: false,
      code: "offer_photos_full",
    });
    expect(await prepareOfferPhoto({ requestId: REQUEST, byteSize: 9e9 })).toMatchObject({
      ok: false,
      code: "too_large",
    });
  });

  it("never look at a file outside that folder, and drop a refused one", async () => {
    const add = (path: string) =>
      addOfferPhoto({ requestId: REQUEST, path, width: 1600, height: 900 });
    expect(await add("trips/other/a.jpg")).toEqual({ ok: false, code: "upload_missing" });
    expect(confirmUploads).not.toHaveBeenCalled();
    reply = refused("photo_too_small");
    expect(await add(`trips/${OFFER}/a.jpg`)).toMatchObject({ code: "photo_too_small" });
    expect(removeMediaFiles.mock.lastCall?.[1]).toEqual([`trips/${OFFER}/a.jpg`]);
  });

  it("move one place at a time and leave storage when removed", async () => {
    await moveOfferPhoto({ requestId: REQUEST, photoId: `${PHOTO}3`, direction: "up" });
    expect(rpc).toHaveBeenLastCalledWith("order_custom_offer_photos", {
      p_offer_id: OFFER,
      p_photo_ids: [`${PHOTO}1`, `${PHOTO}3`, `${PHOTO}2`],
    });
    await removeOfferPhoto({ requestId: REQUEST, photoId: `${PHOTO}3` });
    expect(removeCustomOfferFiles).toHaveBeenCalledOnce();
    // A draft is nobody's business yet (AC-23).
    expect(emailOffers).not.toHaveBeenCalled();
  });

  it("tell the traveler when they change a sent offer", async () => {
    found = { request, offer: offer({ sent: true, live: whole, version: 1 }) };
    await moveOfferPhoto({ requestId: REQUEST, photoId: `${PHOTO}3`, direction: "up" });
    await removeOfferPhoto({ requestId: REQUEST, photoId: `${PHOTO}3` });
    expect(emailOffers.mock.calls).toEqual([[REQUEST], [REQUEST]]);
  });
});

it("takes an offer back with its files", async () => {
  const data = new FormData();
  expect(await withdrawOffer(null, data)).toEqual({ ok: false, code: "not_found" });
  data.set("offerId", OFFER);
  data.set("locale", "ar");
  await withdrawOffer(null, data);
  // The form belongs to an offer that is gone.
  expect(redirect).toHaveBeenCalledWith({ href: "/portal/custom-trips", locale: "ar" });
  expect(rpc).toHaveBeenCalledWith("withdraw_custom_offer", { p_offer_id: OFFER });
  expect(removeCustomOfferFiles).toHaveBeenCalledOnce();
});
