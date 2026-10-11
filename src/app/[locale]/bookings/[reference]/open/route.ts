import { NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { openBookingPage } from "@/lib/bookings/booking-page";
import { rawClientAddress } from "@/lib/bookings/client-address";
import { bookingPagePath } from "@/lib/bookings/links";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { viewCookieName } from "@/lib/bookings/tokens";
import { isDeployment } from "@/lib/site";

// Spec 0004 AC-28 with the G1 review (2026-10-11): where a booking link lands. A valid link token is
// moved into an httpOnly view cookie and the browser goes on to the clean `/bookings/<reference>`,
// so the token never sits in an address that analytics, replays, or browser history keep. A wrong
// token is counted against the address (the booking page's limit) and leads to the same clean page,
// which then shows the 404 page. This route renders nothing, so no recorder ever runs on it.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The view cookie lives about as long as a pilot booking matters; the link itself never expires. */
const VIEW_COOKIE_MAX_AGE_SECONDS = 60 * 24 * 60 * 60;

type Context = { params: Promise<{ locale: string; reference: string }> };

export async function GET(request: Request, context: Context) {
  const { locale, reference } = await context.params;
  if (!hasLocale(routing.locales, locale) || !REFERENCE_PATTERN.test(reference)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const token = new URL(request.url).searchParams.get("token");
  const opened = token
    ? await openBookingPage(reference, { linkToken: token }, rawClientAddress(request.headers))
    : null;

  // A relative Location: never built from the request's Host header.
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: bookingPagePath(reference, locale),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  if (opened?.via === "link" && token) {
    response.cookies.set(viewCookieName(reference), token, {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: VIEW_COOKIE_MAX_AGE_SECONDS,
    });
  }
  return response;
}
