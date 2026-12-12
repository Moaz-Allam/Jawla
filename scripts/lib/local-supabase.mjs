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
    // Spec 0021: local Supabase Storage's S3 endpoint stands in for Cloudflare R2.
    s3Url: pick("STORAGE_S3_URL"),
    s3AccessKeyId: pick("S3_PROTOCOL_ACCESS_KEY_ID"),
    s3SecretAccessKey: pick("S3_PROTOCOL_ACCESS_KEY_SECRET"),
    s3Region: pick("S3_PROTOCOL_REGION"),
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
  assertLocalUrl(local.s3Url);
  return local;
}

/**
 * Spec 0021: the media storage settings for a local run. The app signs uploads for local Supabase
 * Storage's S3 endpoint (the `media` bucket) exactly as it does for Cloudflare R2, and serves the
 * files from the bucket's public path.
 */
export function localMediaEnv(local) {
  return {
    R2_ENDPOINT: local.s3Url,
    R2_REGION: local.s3Region,
    R2_BUCKET: "media",
    R2_ACCESS_KEY_ID: local.s3AccessKeyId,
    R2_SECRET_ACCESS_KEY: local.s3SecretAccessKey,
    R2_ACCOUNT_ID: "",
    NEXT_PUBLIC_MEDIA_BASE_URL: `${local.url.replace(/\/+$/, "")}/storage/v1/object/public/media`,
  };
}

/** Throws unless the URL points at this machine. */
export function assertLocalUrl(url) {
  const { hostname } = new URL(url);
  if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(hostname)) {
    throw new Error(`Refusing to run against a non local Supabase URL (${hostname}).`);
  }
}
