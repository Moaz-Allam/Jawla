"use server";

import { cookies, headers } from "next/headers";
import { platform } from "@/config/platform";
import { dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { captureServerEvent } from "@/lib/observability/server-analytics";
import { normalizeCode } from "@/lib/promo/code";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CheckoutResult } from "./actions";
import { addressKey, clientHash, rawClientAddress } from "./client-address";
import { loadCheckoutBooking } from "./queries";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "./rate-limit";
import { referenceSchema } from "./schemas";
import { checkoutCookieName } from "./tokens";

// Spec 0032 AC-2, AC-3, AC-10: apply or remove a promo code on the checkout page. Like every
// checkout action, the checkout cookie proves this is the browser that made the hold; then one
// `api.checkout_*_promo` function with the secret key decides everything. The browser sends only the
// code text, never a percent or an amount (rule 2). Code checks are limited per address, and wrong
// codes per booking, so nobody can guess codes.

const MAX_CODE_LENGTH = 40;

async function checkoutBookingFor(reference: unknown) {
  const parsed = referenceSchema.safeParse(reference);
  if (!parsed.success) return null;
  const token = (await cookies()).get(checkoutCookieName(parsed.data))?.value;
  return loadCheckoutBooking(parsed.data, token);
}

function limited(seconds: number) {
  return {
    ok: false as const,
    code: "rate_limited",
    detail: { minutes: retryMinutes(seconds) },
  };
}

export async function applyPromoCode(input: {
  reference: string;
  code: string;
}): Promise<CheckoutResult<{ code: string }>> {
  const booking = await checkoutBookingFor(input?.reference);
  if (!booking) return { ok: false, code: "not_found" };
  const raw = typeof input?.code === "string" ? input.code.slice(0, MAX_CODE_LENGTH) : "";
  const code = normalizeCode(raw);
  if (!code) return { ok: false, code: "promo_invalid" };

  const supabase = createAdminClient();
  const who = { analyticsId: booking.analyticsId, bookingId: booking.id };
  const address = clientHash(addressKey(rawClientAddress(await headers())));
  const perAddress = await consumeRateLimit(
    supabase,
    `promo:${address}`,
    platform.promoRateLimit.address,
  );
  if (!perAddress.ok) return limited(perAddress.retryAfterSeconds);
  const wrongKey = `promo-wrong:${booking.id}`;
  const blocked = await rateLimitRetryAfter(
    supabase,
    wrongKey,
    platform.promoRateLimit.wrongPerBooking,
  );
  if (!blocked.ok) return limited(blocked.retryAfterSeconds);

  const { data, error } = await supabase
    .schema("api")
    .rpc("checkout_apply_promo", { p_booking_id: booking.id, p_code: code });
  if (error) {
    const known = dbError(error);
    if (!known) throw new Error(`applyPromoCode failed (${error.code ?? "unknown"}).`);
    if (known.code === "promo_invalid") {
      await consumeRateLimit(supabase, wrongKey, platform.promoRateLimit.wrongPerBooking);
    }
    await captureServerEvent("promo_refused", who, { reason: known.code });
    return { ok: false, code: known.code, detail: known.detail };
  }
  const applied = data?.[0];
  if (!applied) throw new Error("applyPromoCode: the apply function returned no row.");
  logger.info("checkout.promo_applied", { reference: booking.reference, code: applied.promo_code });
  await captureServerEvent("promo_applied", who, { percent: applied.promo_percent });
  return { ok: true, data: { code: applied.promo_code } };
}

export async function removePromoCode(input: {
  reference: string;
}): Promise<CheckoutResult<undefined>> {
  const booking = await checkoutBookingFor(input?.reference);
  if (!booking) return { ok: false, code: "not_found" };
  const { error } = await createAdminClient()
    .schema("api")
    .rpc("checkout_remove_promo", { p_booking_id: booking.id });
  if (error) {
    const known = dbError(error);
    if (!known) throw new Error(`removePromoCode failed (${error.code ?? "unknown"}).`);
    return { ok: false, code: known.code, detail: known.detail };
  }
  return { ok: true, data: undefined };
}
