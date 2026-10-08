// Reads the LOCAL Supabase stack's URL and keys from `supabase status`. Used by dev and test scripts
// so they can never point at a cloud project by accident. Never prints the values.

import { execFileSync } from "node:child_process";

export function readLocalSupabase() {
  let raw;
  try {
    raw = execFileSync("npx supabase status -o json", {
      encoding: "utf8",
      shell: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error("Local Supabase is not running. Start it with `npm run db:start`.");
  }
  const status = JSON.parse(raw.slice(raw.indexOf("{")));
  const pick = (...names) => names.map((n) => status[n]).find(Boolean);
  const local = {
    url: pick("API_URL"),
    publishableKey: pick("PUBLISHABLE_KEY", "ANON_KEY"),
    secretKey: pick("SECRET_KEY", "SERVICE_ROLE_KEY"),
  };
  const missing = Object.entries(local)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `Local Supabase status is missing: ${missing.join(", ")}. Is the stack running?`,
    );
  }
  assertLocalUrl(local.url);
  return local;
}

/** Throws unless the URL points at this machine. */
export function assertLocalUrl(url) {
  const { hostname } = new URL(url);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(hostname)) {
    throw new Error(`Refusing to run against a non local Supabase URL (${hostname}).`);
  }
}
