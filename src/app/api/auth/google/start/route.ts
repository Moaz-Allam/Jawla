import { cookies, headers } from "next/headers";
import { platform } from "@/config/platform";
import {
  GOOGLE_FLOW_SECONDS,
  googleAuthorizeUrl,
  googleFlowCookieName,
  googleSignInEnabled,
  newGoogleFlow,
  sealGoogleFlow,
} from "@/lib/auth/google";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit } from "@/lib/bookings/rate-limit";
import { raiseAlert } from "@/lib/observability/alerts";
import { isDeployment } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { afterSignInPath, signInPath } from "@/lib/tourists/paths";
import { getTouristSession } from "@/lib/tourists/queries";

// Spec 0037 AC-2: "Continue with Google" on /sign-in links here. A signed in tourist goes on at once
// and any other session to /staff; otherwise, within the per address limit, the flow cookie is set
// and the browser goes to Google. Every refusal lands back on /sign-in with one notice.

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
  const locale = url.searchParams.get("locale") === "ar" ? "ar" : "en";
  const next = afterSignInPath(locale, url.searchParams.get("next"));
  const failed = `${signInPath(locale)}?notice=google_failed`;
  if (!googleSignInEnabled()) return go(signInPath(locale));
  try {
    const session = await getTouristSession();
    if (session.status === "other") return go("/staff");
    if (session.status === "tourist" && session.email) return go(next);

    const address = clientHash(addressKey(rawClientAddress(await headers())));
    const limit = await consumeRateLimit(
      createAdminClient(),
      `tgoogle:ip:${address}`,
      platform.googleSignIn,
    );
    if (!limit.ok) return go(failed);

    const flow = newGoogleFlow(locale, next);
    (await cookies()).set(googleFlowCookieName(), sealGoogleFlow(flow), {
      httpOnly: true,
      // Google's redirect back is a top level GET from another site, which `lax` lets through.
      sameSite: "lax",
      secure: isDeployment(),
      path: "/",
      maxAge: GOOGLE_FLOW_SECONDS,
    });
    return go(googleAuthorizeUrl(flow));
  } catch (error) {
    raiseAlert(
      "Google sign in step failed",
      { stage: "start", error: error instanceof Error ? error.message : "unknown" },
      "error",
    );
    return go(failed);
  }
}
