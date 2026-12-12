import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0022 AC-10, AC-11: the agency's reply and an admin's hide, restore, and switch run under the
// staff member's own session (the `api` functions check the agency or the admin's second step and
// audit, rule 7), only after the right guard, never with input Zod refused, and pass the database's
// refusals through.

const REVIEW = "c0000000-0000-4000-8000-000000000001";

let guard: { ok: true } | { ok: false; code: string } = { ok: true };
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => rpcResult); // eslint-disable-line @typescript-eslint/no-unused-vars
let updateResult: { data: unknown; error: unknown } = {
  data: [{ reviews_enabled: true }],
  error: null,
};
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const update = vi.fn((_values: Record<string, unknown>) => ({
  eq: () => ({ select: async () => updateResult }),
}));
const supabase = { schema: () => ({ rpc }), from: () => ({ update }) };
const requireStaff = vi.fn(async (need: { role: string }) =>
  guard.ok ? { ok: true, staff: { role: need.role }, supabase } : guard,
);

vi.mock("@/lib/auth/session", () => ({
  requireStaff,
  requireAdmin: () => requireStaff({ role: "admin" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const captureServerEvent = vi.fn(async (..._args: unknown[]) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
vi.mock("@/lib/observability/server-analytics", () => ({ captureServerEvent }));

const { deleteReviewReply, hideReview, restoreReview, saveReviewReply, setReviewsEnabled } =
  await import("./staff-actions");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  guard = { ok: true };
  rpcResult = { data: null, error: null };
  updateResult = { data: [{ reviews_enabled: true }], error: null };
});

describe("agency replies", () => {
  it("needs an agency login and writes the plain text under its own session", async () => {
    expect(
      await saveReviewReply(null, form({ reviewId: REVIEW, body: " Thank you,\r\nMona! " })),
    ).toEqual({ ok: true });
    expect(requireStaff).toHaveBeenCalledWith({ role: "agency" });
    expect(rpc).toHaveBeenCalledWith("save_review_reply", {
      p_review_id: REVIEW,
      p_body: "Thank you,\nMona!",
    });
    expect(captureServerEvent).toHaveBeenCalledWith("review_reply_posted", {
      analyticsId: null,
      bookingId: REVIEW,
    });
  });

  it("writes nothing without the guard or with a bad reply", async () => {
    guard = { ok: false, code: "forbidden" };
    expect(await saveReviewReply(null, form({ reviewId: REVIEW, body: "Thanks" }))).toEqual({
      ok: false,
      code: "forbidden",
    });
    guard = { ok: true };
    expect(await saveReviewReply(null, form({ reviewId: REVIEW, body: "  " }))).toEqual({
      ok: false,
      code: "invalid_reply",
    });
    expect(await saveReviewReply(null, form({ reviewId: "nope", body: "Thanks" }))).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("passes the database's refusals through, and a foreign caller reads as forbidden", async () => {
    for (const code of ["review_hidden", "reply_hidden", "contact_details", "not_found"]) {
      rpcResult = { data: null, error: { code: "P0001", message: code } };
      expect(await saveReviewReply(null, form({ reviewId: REVIEW, body: "Thanks" }))).toEqual({
        ok: false,
        code,
      });
    }
    rpcResult = { data: null, error: { code: "42501", message: "forbidden" } };
    expect(await deleteReviewReply(null, form({ reviewId: REVIEW }))).toEqual({
      ok: false,
      code: "forbidden",
    });
  });
});

describe("admin moderation", () => {
  it("hides a review or a reply with the reason, under the admin's session", async () => {
    expect(await hideReview(null, form({ reviewId: REVIEW, reason: " Phone number " }))).toEqual({
      ok: true,
    });
    expect(requireStaff).toHaveBeenCalledWith({ role: "admin" });
    expect(rpc).toHaveBeenLastCalledWith("admin_hide_review", {
      p_review_id: REVIEW,
      p_reason: "Phone number",
    });
    expect(captureServerEvent).toHaveBeenCalledWith("review_hidden", expect.anything());
    await hideReview(null, form({ reviewId: REVIEW, reason: "Abuse", target: "reply" }));
    expect(rpc).toHaveBeenLastCalledWith("admin_hide_review_reply", {
      p_review_id: REVIEW,
      p_reason: "Abuse",
    });
  });

  it("needs a reason to hide, and restores either target", async () => {
    expect(await hideReview(null, form({ reviewId: REVIEW, reason: "" }))).toEqual({
      ok: false,
      code: "invalid_reason",
    });
    expect(rpc).not.toHaveBeenCalled();
    await restoreReview(null, form({ reviewId: REVIEW }));
    expect(rpc).toHaveBeenLastCalledWith("admin_restore_review", { p_review_id: REVIEW });
    await restoreReview(null, form({ reviewId: REVIEW, target: "reply" }));
    expect(rpc).toHaveBeenLastCalledWith("admin_restore_review_reply", { p_review_id: REVIEW });
  });

  it("turns the switch on or off through the settings row, refusing anything else", async () => {
    expect(await setReviewsEnabled(null, form({ enabled: "true" }))).toEqual({ ok: true });
    expect(update).toHaveBeenCalledWith({ reviews_enabled: true });
    expect(await setReviewsEnabled(null, form({ enabled: "yes" }))).toEqual({
      ok: false,
      code: "invalid_input",
    });
    updateResult = { data: [], error: null };
    expect(await setReviewsEnabled(null, form({ enabled: "false" }))).toEqual({
      ok: false,
      code: "forbidden",
    });
  });

  it("does nothing without the admin guard", async () => {
    guard = { ok: false, code: "two_step_required" };
    expect(await hideReview(null, form({ reviewId: REVIEW, reason: "Spam" }))).toEqual(guard);
    expect(await setReviewsEnabled(null, form({ enabled: "true" }))).toEqual(guard);
    expect(rpc).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});
