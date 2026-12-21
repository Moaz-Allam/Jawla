import "server-only";
import { appOrigin, isDeployment, productionHost } from "@/lib/site";

// Cloudflare Turnstile for Reserve Now (spec 0004 AC-11): the browser runs the managed widget, the
// server checks the token with siteverify before anything touches inventory. Fails closed: a missing,
// failed, or unverifiable check is a refusal, and a deployment without the secret key throws.
//
// Local machines and CI use Cloudflare's published always passing test keys. Their siteverify answer
// carries `metadata.result_with_testing_key` and a fixed hostname, so it is accepted only off
// deployments; a deployment never accepts a test key result.

type Env = Record<string, string | undefined>;

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_ACTION = "reserve";
/** Spec 0012 AC-3: the tourist sign in widget's action (same hostname checks as Reserve Now). */
export const TOURIST_SIGN_IN_ACTION = "tourist_sign_in";
/** Spec 0023 AC-4: the staff "Forgot password?" form. */
export const STAFF_PASSWORD_RESET_ACTION = "staff_password_reset";
/** Spec 0023 review: the new password form behind a reset link (keeps random tokens off Auth). */
export const STAFF_PASSWORD_SET_ACTION = "staff_password_set";
/** Spec 0023 review: the staff sign in form (keeps scripted guessing off the shared Auth limits). */
export const STAFF_SIGN_IN_ACTION = "staff_sign_in";
/** Cloudflare's published test site key: always passes, visible widget. */
export const TEST_SITE_KEY = "1x00000000000000000000AA";
/** Cloudflare's published test secret key: always passes. */
const TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";
const TOKEN_MAX_LENGTH = 2048;

/** The widget's site key; null on a deployment that has none (Reserve Now then stays closed). */
export function turnstileSiteKey(env: Env = process.env): string | null {
  const key = env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (key) return key;
  return isDeployment(env) ? null : TEST_SITE_KEY;
}

function secretKey(env: Env): string {
  const key = env.TURNSTILE_SECRET_KEY;
  if (key) return key;
  if (isDeployment(env)) {
    throw new Error(
      "Missing environment variable TURNSTILE_SECRET_KEY on a deployment. See .env.example.",
    );
  }
  return TEST_SECRET_KEY;
}

/** Hostnames a real token may come from: this deployment's own origin and production. */
export function allowedHostnames(env: Env = process.env): Set<string> {
  if (!isDeployment(env)) return new Set(["localhost", "127.0.0.1"]);
  const hosts = new Set([new URL(appOrigin(env)).hostname]);
  const production = productionHost(env);
  if (production) hosts.add(production);
  return hosts;
}

type SiteverifyResult = {
  success?: unknown;
  action?: unknown;
  hostname?: unknown;
  metadata?: { result_with_testing_key?: unknown };
};

/**
 * True only for a token Cloudflare accepts, for the expected action (Reserve Now unless given), from
 * one of our hostnames.
 */
export async function verifyTurnstile(
  input: { token: string; remoteIp: string; action?: string },
  deps: { fetch?: typeof fetch; env?: Env } = {},
): Promise<boolean> {
  const env = deps.env ?? process.env;
  const request = deps.fetch ?? fetch;
  const secret = secretKey(env);
  if (!input.token || input.token.length > TOKEN_MAX_LENGTH) return false;

  let result: SiteverifyResult;
  try {
    const response = await request(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: input.token, remoteip: input.remoteIp }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) return false;
    result = (await response.json()) as SiteverifyResult;
  } catch {
    // Network error, timeout, or a body that is not JSON: unverifiable, so refused.
    return false;
  }

  if (result.success !== true) return false;
  if (result.metadata?.result_with_testing_key === true) return !isDeployment(env);
  return (
    result.action === (input.action ?? TURNSTILE_ACTION) &&
    typeof result.hostname === "string" &&
    allowedHostnames(env).has(result.hostname)
  );
}
