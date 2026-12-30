import "server-only";
import { cookies } from "next/headers";
import { isDeployment } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { settleOpenPayment } from "./payment-flow";
import { checkoutCookieName, checkoutToken } from "./tokens";

// The start and the end of a checkout, shared by the trip page (spec 0004) and a custom trip offer (spec
// 0033). Neither proves who asks: every caller does that first. This is not a "use server" file on purpose,
// so a browser can never call it.

const COOKIE_MAX_AGE_SECONDS = 24 * 60 * 60;

/** The cookie that opens `/checkout/<reference>` in this browser only (spec 0004 AC-11). */
export async function setCheckoutCookie(booking: { id: string; reference: string }): Promise<void> {
  (await cookies()).set(
    checkoutCookieName(booking.reference),
    checkoutToken({ id: booking.id, tokenVersion: 1 }),
    {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: COOKIE_MAX_AGE_SECONDS,
    },
  );
}

export async function checkoutCookie(reference: string): Promise<string | undefined> {
  return (await cookies()).get(checkoutCookieName(reference))?.value;
}

/**
 * Ends a checkout (spec 0004 AC-16): an open payment is settled with the provider first, then the hold ends
 * and its seats return. `paid`: the money had already arrived, so the booking stands. `unavailable`: the
 * provider could not be asked, so nothing was ended. Ending what already ended is simply `ended`.
 */
export async function endCheckout(bookingId: string): Promise<"ended" | "paid" | "unavailable"> {
  const settled = await settleOpenPayment(bookingId, "cancelled");
  if (settled === "paid" || settled === "unavailable") return settled;
  const { error } = await createAdminClient()
    .schema("api")
    .rpc("checkout_cancel_hold", { p_booking_id: bookingId });
  if (error) throw new Error(`endCheckout failed (${error.code ?? "unknown"}).`);
  return "ended";
}
