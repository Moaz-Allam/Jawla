import { stringFromBase64URL } from "@supabase/ssr";
import { isTouristClaims } from "./claims";

// The header's account control decides in the browser (owner 2026-12-17: customer pages are cached,
// so the server never reads the visitor's cookies to draw them). It reads the claims of the Supabase
// session cookie WITHOUT verifying them: they only pick which control to draw ("Sign in", the
// tourist's menu, or "Staff area"). Every page and action behind those controls checks the session
// on the server as before (`getClaims`, RLS), so a forged cookie shows a menu and opens nothing.
// Pure, so it is unit tested without a browser.

export type HeaderAccount =
  { kind: "none" } | { kind: "tourist"; email: string } | { kind: "staff" };

const AUTH_COOKIE = /^(sb-.+-auth-token)(?:\.(\d+))?$/;
const BASE64_PREFIX = "base64-";

/** Parses `document.cookie` into name → value (values URI decoded). */
export function parseCookieHeader(header: string): Map<string, string> {
  const jar = new Map<string, string>();
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    try {
      jar.set(name, decodeURIComponent(part.slice(index + 1).trim()));
    } catch {
      jar.set(name, part.slice(index + 1).trim());
    }
  }
  return jar;
}

/** The session JSON of the first Supabase auth cookie, chunks (`.0`, `.1`, ...) joined. */
function sessionValue(jar: Map<string, string>): string | null {
  const chunks = new Map<string, Map<number, string>>();
  for (const [name, value] of jar) {
    const match = AUTH_COOKIE.exec(name);
    const key = match?.[1];
    if (!match || !key) continue;
    const parts = chunks.get(key) ?? new Map<number, string>();
    parts.set(match[2] === undefined ? -1 : Number(match[2]), value);
    chunks.set(key, parts);
  }
  for (const parts of chunks.values()) {
    let value = parts.get(-1);
    if (value === undefined) {
      value = "";
      for (let index = 0; parts.has(index); index++) value += parts.get(index);
    }
    if (!value) continue;
    try {
      return value.startsWith(BASE64_PREFIX)
        ? stringFromBase64URL(value.slice(BASE64_PREFIX.length))
        : value;
    } catch {
      continue;
    }
  }
  return null;
}

/** The access token's payload (unverified), or null. */
function accessTokenClaims(session: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(session);
    const token =
      typeof parsed === "object" && parsed !== null
        ? (parsed as { access_token?: unknown }).access_token
        : null;
    if (typeof token !== "string") return null;
    const payload = token.split(".")[1];
    if (!payload) return null;
    const claims: unknown = JSON.parse(stringFromBase64URL(payload));
    return typeof claims === "object" && claims !== null
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Which account control the header draws for this cookie header (spec 0016 AC-1). */
export function headerAccount(cookieHeader: string): HeaderAccount {
  const session = sessionValue(parseCookieHeader(cookieHeader));
  const claims = session ? accessTokenClaims(session) : null;
  if (!claims || typeof claims.sub !== "string" || !claims.sub) return { kind: "none" };
  if (isTouristClaims(claims)) {
    return { kind: "tourist", email: typeof claims.email === "string" ? claims.email : "" };
  }
  return { kind: "staff" };
}
