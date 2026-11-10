// AC-20: where the currency picker goes back to. Only a path on this site (one leading "/", never
// "//" or "/\"), with `min`, `max`, and `cur` removed so a price filter typed in the old currency is
// never read in the new one (AC-24). Anything else goes to the fallback (the locale home).

const DROPPED = ["min", "max", "cur", "page"];

export function safeReturnPath(raw: unknown, fallback: string): string {
  if (typeof raw !== "string" || raw.length > 2048) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  let url: URL;
  try {
    url = new URL(raw, "https://leal.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "https://leal.invalid") return fallback;
  for (const key of DROPPED) url.searchParams.delete(key);
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}
