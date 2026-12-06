// AC-20: where the currency picker goes back to. Only a path on this site (one leading "/", never
// "//" or "/\"), with `min`, `max`, and `cur` removed so a price filter typed in the old currency is
// never read in the new one (AC-24); `page` goes too, since the result set changes. Anything else
// goes to the fallback (the locale home). The check runs again on the normalized result, because a
// path like `/a/..//evil.com` only becomes `//evil.com` after the URL parser resolves it (review
// 2026-11-10).

const DROPPED = ["min", "max", "cur", "page"];

function isSameSitePath(path: string): boolean {
  return path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\");
}

export function safeReturnPath(raw: unknown, fallback: string): string {
  return safeSitePath(raw, fallback, DROPPED);
}

/**
 * Spec 0016 AC-3: where sign in goes next. The same same-site rule as above, keeping the whole
 * query (a price filter stays valid, since the currency does not change).
 */
export function safeNextPath(raw: unknown, fallback: string): string {
  return safeSitePath(raw, fallback, []);
}

function safeSitePath(raw: unknown, fallback: string, dropped: readonly string[]): string {
  if (typeof raw !== "string" || raw.length > 2048) return fallback;
  // Backslashes and control characters (tab, CR, LF...) are never part of a path we write.
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  if (!isSameSitePath(raw)) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "https://leal.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "https://leal.invalid") return fallback;
  for (const key of dropped) url.searchParams.delete(key);
  const query = url.searchParams.toString();
  const result = `${url.pathname}${query ? `?${query}` : ""}`;
  return isSameSitePath(result) ? result : fallback;
}
