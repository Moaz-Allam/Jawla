import { NextResponse } from "next/server";
import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { isDeployment } from "@/lib/site";
import {
  bookingLinkExpired,
  bookingSignInCookieName,
  bookingSignInPagePath,
  parseBookingLinkToken,
} from "@/lib/tourists/booking-link";

// Spec 0020 AC-2 (security review 2026-12-10): where the confirmation email's "Sign in and save my
// details" button lands first. A token of the right shape that has not expired moves into an
// httpOnly cookie for the rest of its life, and the browser goes on to the clean
// `/bookings/<reference>/sign-in`, so the token never sits in an address that the page, browser
// history, analytics, or replays keep. Nothing is checked against the booking here and nothing is
// counted: the page and the button do that. A bad token clears the cookie, so the page shows the
// failure. This route renders nothing.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ locale: string; reference: string }> };

export async function GET(request: Request, context: Context) {
  const { locale, reference } = await context.params;
  if (!hasLocale(routing.locales, locale) || !REFERENCE_PATTERN.test(reference)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const raw = new URL(request.url).searchParams.get("token");
  const token = parseBookingLinkToken(raw);
  const now = new Date();

  // A relative Location: never built from the request's Host header.
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: bookingSignInPagePath(reference, locale),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  const name = bookingSignInCookieName(reference);
  if (token && raw && !bookingLinkExpired(token, now)) {
    response.cookies.set(name, raw, {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: Math.max(1, token.expiresAt - Math.floor(now.getTime() / 1000)),
    });
  } else {
    response.cookies.set(name, "", {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
  return response;
}
