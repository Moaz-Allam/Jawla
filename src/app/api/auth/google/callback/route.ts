import { cookies } from "next/headers";
import {
  exchangeGoogleCode,
  googleFlowCookieName,
  openGoogleFlow,
  stateMatches,
} from "@/lib/auth/google";
import { isTouristClaims } from "@/lib/auth/claims";
import { setCurrencyCookie } from "@/lib/fx/cookie";
import { raiseAlert } from "@/lib/observability/alerts";
import { isDeployment } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { savedCurrencyOf } from "@/lib/tourists/account";
import { hasAuthCookie } from "@/lib/tourists/booking-link-check";
import { signInPath } from "@/lib/tourists/paths";
import { getTouristSession } from "@/lib/tourists/queries";
import { prepareTouristSignIn } from "@/lib/tourists/send-code";
import { normalizeTouristEmail, SIGN_IN_VERIFY_TYPE } from "@/lib/tourists/sign-in";

// Spec 0037 AC-3 to AC-6: Google sends the browser back here. The flow cookie (signed, ten minutes,
// used once) must match the state; the code is traded at Google for a verified email; then the usual
// tourist sign in runs on the server, as for the confirmation email's link (spec 0020): staff emails
// and users without the tourist mark get nothing, a new email gets a tourist account, and the session
// is checked to be that tourist's before the browser goes on to `next`. A staff session, an unread
// session cookie, or a tourist signed in with another email is never replaced. Errors are reported
// with a stage and a code only: never the email or the code.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function go(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const name = googleFlowCookieName();
  const flow = openGoogleFlow(jar.get(name)?.value);
  // Used once, whatever happens next.
  jar.set(name, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isDeployment(),
    path: "/",
    maxAge: 0,
  });
  const locale = flow?.locale ?? (url.searchParams.get("hl") === "ar" ? "ar" : "en");
  const failed = `${signInPath(locale)}?notice=google_failed`;
  const code = url.searchParams.get("code");
  if (!flow || !code || !stateMatches(flow, url.searchParams.get("state"))) return go(failed);

  let stage = "session";
  try {
    const session = await getTouristSession();
    if (session.status === "other") return go(failed);
    if (session.status === "anonymous" && (await hasAuthCookie())) return go(failed);

    stage = "exchange";
    const email = normalizeTouristEmail(await exchangeGoogleCode(code, flow));
    if (!email) return go(failed);
    if (session.status === "tourist") {
      return go(session.email === email ? flow.next : failed);
    }

    stage = "prepare";
    const prepared = await prepareTouristSignIn(email, flow.locale);
    if (prepared.outcome !== "ready") return go(failed);

    stage = "verify";
    const supabase = await createClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: prepared.hashedToken,
      type: SIGN_IN_VERIFY_TYPE,
    });
    if (verifyError) throw new Error(`Signing in failed (${verifyError.code ?? "unknown"}).`);
    const { data } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (
      !claims?.sub ||
      claims.sub !== prepared.user.id ||
      !isTouristClaims(claims) ||
      normalizeTouristEmail(claims.email) !== email
    ) {
      await supabase.auth.signOut({ scope: "local" });
      throw new Error("Signing in gave a session that is not this tourist's.");
    }
    // Spec 0016 AC-7: the account's saved display currency becomes this browser's.
    const currency = savedCurrencyOf(claims.user_metadata);
    if (currency) await setCurrencyCookie(currency);
    return go(flow.next);
  } catch (error) {
    raiseAlert(
      "Google sign in step failed",
      { stage, error: error instanceof Error ? error.message : "unknown" },
      "error",
    );
    return go(failed);
  }
}
