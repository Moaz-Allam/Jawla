import "server-only";

type Env = Record<string, string | undefined>;

/**
 * Spec 0038 decision 5: who sees "Paste your trip". `TRIP_HELPER` empty or unknown: nobody. `admin`:
 * only admins, so the owner tries it first. `on`: agencies too.
 */
export function tripHelperFor(viewer: "agency" | "admin", env: Env = process.env): boolean {
  const mode = env.TRIP_HELPER?.trim();
  return mode === "on" || (mode === "admin" && viewer === "admin");
}
