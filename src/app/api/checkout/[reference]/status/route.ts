import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { lookupAndApply } from "@/lib/bookings/payment-flow";
import { loadCheckoutBooking } from "@/lib/bookings/queries";
import { referenceSchema } from "@/lib/bookings/schemas";
import { holdEndedWithoutPayment } from "@/lib/bookings/status";
import { checkoutCookieName } from "@/lib/bookings/tokens";

// Spec 0004 AC-27: the return page asks here every 2 seconds. Only the checkout cookie opens it (the
// link token cannot). With `?lookup=1` (sent from 5 seconds on) a still pending payment is looked up
// at XPay, at most every 5 seconds per payment, and applied through the webhook's path. The answer
// carries states only, never personal data. Never cached.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(request: Request, context: { params: Promise<{ reference: string }> }) {
  const reference = referenceSchema.safeParse((await context.params).reference);
  if (!reference.success)
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  const token = (await cookies()).get(checkoutCookieName(reference.data))?.value;

  let booking = await loadCheckoutBooking(reference.data, token);
  if (!booking)
    return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });

  const latest = booking.payments.at(-1);
  if (new URL(request.url).searchParams.get("lookup") === "1" && latest?.status === "PENDING") {
    const outcome = await lookupAndApply(latest.id);
    if (outcome !== "skipped" && outcome !== "noop")
      booking = await loadCheckoutBooking(reference.data, token);
    if (!booking)
      return NextResponse.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
  }

  const payment = booking.payments.at(-1);
  return NextResponse.json(
    {
      booking: booking.status,
      payment: payment?.status ?? null,
      // Never "expired" while a payment is open: a late payment still confirms or refunds (AC-24).
      expired: holdEndedWithoutPayment(booking.status, booking.holdExpiresAt, payment),
    },
    { headers: NO_STORE },
  );
}
