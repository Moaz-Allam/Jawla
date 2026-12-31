import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { appHmacSecret } from "@/lib/bookings/tokens";
import { appOrigin, isDeployment } from "@/lib/site";

// Continue with Google for tourists (spec 0037): the one door for the Google OAuth client (rule 4,
// lint enforced). Our own server runs the authorization code flow with PKCE, a state and a nonce held
// in a signed, httpOnly, ten minute cookie; Google's answer comes straight from its token endpoint
// over TLS, so the ID token is read without fetching keys (OpenID Connect Core 3.1.3.7) but its
// issuer, audience, expiry, nonce, and verified email are all checked. Only a verified email leaves
// this module; the sign in itself is the usual tourist one (`prepareTouristSignIn`), so Supabase Auth
// sign ups stay off and staff emails are refused the same way. Off unless both settings are set.

type Env = Record<string, string | undefined>;

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
export const GOOGLE_FLOW_SECONDS = 600;
export const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";

function settings(env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env.GOOGLE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_OAUTH_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** The button shows, and the routes run, only with both settings. */
export function googleSignInEnabled(env: Env = process.env): boolean {
  return settings(env) !== null;
}

export function googleRedirectUri(env: Env = process.env): string {
  return `${appOrigin(env)}${GOOGLE_CALLBACK_PATH}`;
}

export function googleFlowCookieName(env: Env = process.env): string {
  return `${isDeployment(env) ? "__Host-" : ""}leal_google`;
}

function base64url(buffer: Buffer): string {
  return buffer.toString("base64url");
}

/** What the start route keeps for the callback: never sent to Google except the challenge. */
export type GoogleFlow = {
  state: string;
  verifier: string;
  nonce: string;
  locale: "en" | "ar";
  next: string;
  expiresAt: number;
};

export function newGoogleFlow(locale: "en" | "ar", next: string, nowMs = Date.now()): GoogleFlow {
  return {
    state: base64url(randomBytes(32)),
    verifier: base64url(randomBytes(48)),
    nonce: base64url(randomBytes(32)),
    locale,
    next,
    expiresAt: Math.floor(nowMs / 1000) + GOOGLE_FLOW_SECONDS,
  };
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`google-flow:v1:${payload}`).digest("base64url");
}

export function sealGoogleFlow(flow: GoogleFlow, secret: string = appHmacSecret()): string {
  const payload = base64url(Buffer.from(JSON.stringify(flow), "utf8"));
  return `${payload}.${sign(payload, secret)}`;
}

/** The cookie's flow when its signature holds and it has not expired, else null. */
export function openGoogleFlow(
  raw: string | undefined,
  secret: string = appHmacSecret(),
  nowMs = Date.now(),
): GoogleFlow | null {
  if (!raw || raw.length > 2048) return null;
  const [payload, mac, extra] = raw.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const flow = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as GoogleFlow;
    if (
      typeof flow.state !== "string" ||
      typeof flow.verifier !== "string" ||
      typeof flow.nonce !== "string" ||
      typeof flow.next !== "string" ||
      (flow.locale !== "en" && flow.locale !== "ar") ||
      typeof flow.expiresAt !== "number" ||
      flow.expiresAt * 1000 <= nowMs
    ) {
      return null;
    }
    return flow;
  } catch {
    return null;
  }
}

/** Constant time compare of the state Google sent back with the cookie's. */
export function stateMatches(flow: GoogleFlow, given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(flow.state);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function googleAuthorizeUrl(flow: GoogleFlow, env: Env = process.env): string {
  const config = settings(env);
  if (!config) throw new Error("Google sign in is not set up.");
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", googleRedirectUri(env));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email");
  url.searchParams.set("state", flow.state);
  url.searchParams.set("nonce", flow.nonce);
  url.searchParams.set(
    "code_challenge",
    base64url(createHash("sha256").update(flow.verifier).digest()),
  );
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("hl", flow.locale);
  return url.toString();
}

/** The checks on the ID token's claims (spec 0037 AC-4). Returns the lowercased email, or null. */
export function verifiedGoogleEmail(
  claims: unknown,
  expected: { clientId: string; nonce: string },
  nowMs = Date.now(),
): string | null {
  if (!claims || typeof claims !== "object") return null;
  const c = claims as Record<string, unknown>;
  const aud = c.aud;
  const audiences = Array.isArray(aud) ? aud : [aud];
  if (!ISSUERS.has(String(c.iss))) return null;
  if (!audiences.includes(expected.clientId)) return null;
  if (audiences.length > 1 && c.azp !== expected.clientId) return null;
  if (typeof c.exp !== "number" || c.exp * 1000 <= nowMs) return null;
  if (typeof c.nonce !== "string" || c.nonce !== expected.nonce) return null;
  if (c.email_verified !== true && c.email_verified !== "true") return null;
  if (typeof c.email !== "string" || c.email.length === 0) return null;
  return c.email.toLowerCase();
}

/** The ID token's payload; its signature is not needed because it came straight from Google. */
function idTokenClaims(idToken: unknown): unknown {
  if (typeof idToken !== "string") return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Trades the code for tokens at Google's token endpoint (with the client secret and the PKCE
 * verifier) and returns the verified email, or null when Google refuses or a check fails.
 */
export async function exchangeGoogleCode(
  code: string,
  flow: GoogleFlow,
  env: Env = process.env,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  const config = settings(env);
  if (!config) return null;
  const response = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: googleRedirectUri(env),
      code_verifier: flow.verifier,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as { id_token?: unknown } | null;
  return verifiedGoogleEmail(idTokenClaims(body?.id_token), {
    clientId: config.clientId,
    nonce: flow.nonce,
  });
}
