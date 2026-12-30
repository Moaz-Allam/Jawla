import { beforeEach, expect, it, vi } from "vitest";

// Spec 0033 AC-17: tidying up after a paid custom trip never undoes or breaks the payment.

let answer: { data: unknown; error: { code: string } | null };
const rpc = vi.fn(async (...args: unknown[]) => (void args, answer));
const removeCustomOfferFiles = vi.fn(async () => undefined);
const error = vi.fn();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ schema: () => ({ rpc }) }) }));
vi.mock("@/lib/media/server", () => ({ removeCustomOfferFiles }));
vi.mock("@/lib/observability/logger", () => ({ logger: { error } }));

const { finishCustomTrip } = await import("./finish");

beforeEach(() => vi.clearAllMocks());

it("deletes the files only when offers were deleted", async () => {
  answer = { data: true, error: null };
  await finishCustomTrip("b1");
  expect(rpc).toHaveBeenCalledWith("custom_request_finish", { p_booking_id: "b1" });
  expect(removeCustomOfferFiles).toHaveBeenCalledTimes(1);
  answer = { data: false, error: null };
  await finishCustomTrip("b1");
  expect(removeCustomOfferFiles).toHaveBeenCalledTimes(1);
});

it("reports a failure and never throws", async () => {
  answer = { data: null, error: { code: "57014" } };
  await finishCustomTrip("b1");
  answer = { data: true, error: null };
  removeCustomOfferFiles.mockRejectedValueOnce(new Error("storage down"));
  await finishCustomTrip("b1");
  expect(error).toHaveBeenCalledTimes(2);
});
