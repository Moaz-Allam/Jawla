import "server-only";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { appOrigin, isDeployment, productionHost } from "@/lib/site";

// Cloudflare Turnstile for Reserve Now (spec 0004 AC-11): the browser runs the managed widget, the
// server checks the token with siteverify before anything touches inventory. Fails closed: a missing,
// failed, or unverifiable check is a refusal, and a deployment without the secret key throws.
//
// Local machines and CI use Cloudflare's published always passing test keys. Their siteverify answer
// carries `metadata.result_with_testing_key` and a fixed hostname, so it is accepted only off
// deployments; a deployment never accepts a test key result.
//
// Why a check failed is recorded (2026-12-22: Hostinger's secret key held the site key, so every
// Reserve Now failed and nothing said why). A failure that points at our setup (Cloudflare refuses
// the secret, cannot be reached, answers for another hostname, or a test key on a deployment) raises
// a Sentry alert; a failure that points at the visitor (an expired, reused or bad token) is only
// logged. The token and the visitor's address are never recorded.

type Env = Record<string, string | undefined>;

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_ACTION = "reserve";
/** Spec 0012 AC-3: the tourist sign in widget's action (same hostname checks as Reserve Now). */
export const TOURIST_SIGN_IN_ACTION = "tourist_sign_in";
/** Spec 0029 AC-B1: the tourist password sign in form. */
export const TOURIST_PASSWORD_SIGN_IN_ACTION = "tourist_password_sign_in";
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
  // Trimmed: a key pasted into a hosting panel can carry a trailing space or line break.
  const key = env.TURNSTILE_SECRET_KEY?.trim();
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
  "error-codes"?: unknown;
  action?: unknown;
  hostname?: unknown;
  metadata?: { result_with_testing_key?: unknown };
};

/** Siteverify error codes that mean our own setup is wrong, not the visitor's token. */
const SETUP_ERROR_CODES = new Set([
  "missing-input-secret",
  "invalid-input-secret",
  "bad-request",
  "internal-error",
]);

export type TurnstileFailure = {
  /** "setup": our configuration or Cloudflare; "visitor": the token itself. */
  kind: "setup" | "visitor";
  reason: string;
  action: string;
  errorCodes?: string;
  hostname?: string;
};

function reportFailure(failure: TurnstileFailure): void {
  const attributes = {
    reason: failure.reason,
    action: failure.action,
    error_codes: failure.errorCodes ?? null,
    hostname: failure.hostname ?? null,
  };
  if (failure.kind === "setup") {
    raiseAlert("Security check (Turnstile) refused by our setup", attributes);
  } else {
    logger.warn("Security check (Turnstile) failed", attributes);
  }
}

function errorCodes(result: SiteverifyResult): string[] {
  const codes = result["error-codes"];
  return Array.isArray(codes)
    ? codes.filter((code): code is string => typeof code === "string")
    : [];
}

/**
 * True only for a token Cloudflare accepts, for the expected action (Reserve Now unless given), from
 * one of our hostnames.
 */
export async function verifyTurnstile(
  input: { token: string; remoteIp: string; action?: string },
  deps: { fetch?: typeof fetch; env?: Env; report?: (failure: TurnstileFailure) => void } = {},
): Promise<boolean> {
  const env = deps.env ?? process.env;
  const request = deps.fetch ?? fetch;
  const report = deps.report ?? reportFailure;
  const action = input.action ?? TURNSTILE_ACTION;
  const secret = secretKey(env);
  const fail = (failure: Omit<TurnstileFailure, "action">) => {
    report({ ...failure, action });
    return false;
  };

  if (!input.token || input.token.length > TOKEN_MAX_LENGTH) {
    return fail({ kind: "visitor", reason: input.token ? "token_too_long" : "no_token" });
  }
  // The public site key in the secret's place (what broke Reserve Now on 2026-12-22).
  if (secret === env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim()) {
    return fail({ kind: "setup", reason: "secret_is_site_key" });
  }

  let result: SiteverifyResult;
  try {
    const response = await request(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: input.token, remoteip: input.remoteIp }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!response.ok) return fail({ kind: "setup", reason: `http_${response.status}` });
    result = (await response.json()) as SiteverifyResult;
  } catch {
    // Network error, timeout, or a body that is not JSON: unverifiable, so refused.
    return fail({ kind: "setup", reason: "unreachable_or_not_json" });
  }

  if (result.success !== true) {
    const codes = errorCodes(result);
    const setup = codes.length === 0 || codes.some((code) => SETUP_ERROR_CODES.has(code));
    return fail({
      kind: setup ? "setup" : "visitor",
      reason: "not_success",
      errorCodes: codes.join(",") || undefined,
    });
  }
  if (result.metadata?.result_with_testing_key === true) {
    if (!isDeployment(env)) return true;
    return fail({ kind: "setup", reason: "test_key_on_deployment" });
  }
  if (result.action !== action) {
    return fail({ kind: "visitor", reason: "wrong_action" });
  }
  const hostname = typeof result.hostname === "string" ? result.hostname : "";
  if (!allowedHostnames(env).has(hostname)) {
    return fail({ kind: "setup", reason: "hostname_not_allowed", hostname: hostname || undefined });
  }
  return true;
}
