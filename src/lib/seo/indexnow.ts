import "server-only";
import { after } from "next/server";
import { routing } from "@/i18n/routing";
import { publicPath } from "@/lib/discovery/seo";
import { logger } from "@/lib/observability/logger";
import { deployEnv, siteUrl } from "@/lib/site";

// IndexNow (spec 0018 AC-14 to AC-16): tells Bing, Yandex, and the other IndexNow engines that a
// public page changed, the moment an admin publishes, edits, or hides a trip. The key is public by
// protocol (engines fetch it from `keyLocation`), but it is read from env only here (owner; lint
// enforced). Pings go out on production only, after the response, with a timeout; a failure is
// logged without the key and never reaches the admin's action. Only public URLs are sent.

const ENDPOINT = "https://api.indexnow.org/indexnow";
const TIMEOUT_MS = 5000;
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

/** Where the key file is served (`src/app/indexnow-key.txt/route.ts`), named in `keyLocation`. */
export const INDEXNOW_KEY_PATH = "/indexnow-key.txt";

type Env = Record<string, string | undefined>;

/** The configured key, or null when it is missing or not 8 to 128 letters, digits, or hyphens. */
export function indexNowKey(env: Env = process.env): string | null {
  const key = env.INDEXNOW_KEY?.trim();
  return key && KEY_PATTERN.test(key) ? key : null;
}

/** Previews share the production database but must never announce URLs: production only. */
export function shouldPing(env: Env = process.env): boolean {
  return deployEnv(env) === "production" && indexNowKey(env) !== null;
}

export type IndexNowRequest = {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};

/** Each path (without a language prefix) in every language, as full URLs, without repeats. */
export function indexNowRequest(paths: readonly string[], key: string, base: URL): IndexNowRequest {
  const urls = new Set<string>();
  for (const path of paths) {
    for (const locale of routing.locales)
      urls.add(new URL(publicPath(locale, path), base).toString());
  }
  return {
    host: base.host,
    key,
    keyLocation: new URL(INDEXNOW_KEY_PATH, base).toString(),
    urlList: [...urls],
  };
}

type SendOptions = { env?: Env; base?: URL; fetchImpl?: typeof fetch };

/** One IndexNow request. Never throws: a refusal, a network error, or a timeout is only logged. */
export async function sendIndexNow(
  paths: readonly string[],
  { env = process.env, base, fetchImpl = fetch }: SendOptions = {},
): Promise<void> {
  if (paths.length === 0 || !shouldPing(env)) return;
  // Everything after the gate sits in the try, a malformed site address included (security review).
  let urls = 0;
  try {
    const request = indexNowRequest(paths, indexNowKey(env)!, base ?? siteUrl());
    urls = request.urlList.length;
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      logger.warn("IndexNow refused a ping", { status: response.status, urls });
    }
  } catch (error) {
    logger.warn("IndexNow ping failed", {
      reason: error instanceof Error ? error.name : "unknown",
      urls,
    });
  }
}

/**
 * After a successful admin action: announce these public paths (no language prefix) once the
 * response is sent. Does nothing off production or without a key.
 */
export function pingIndexNow(paths: readonly string[]): void {
  if (paths.length === 0 || !shouldPing()) return;
  after(() => sendIndexNow(paths));
}
