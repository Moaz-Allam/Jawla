// Where the media bucket lives (spec 0027): the R2 endpoint, region, and bucket. None of these is a
// secret (the account id is in every R2 URL), so next.config.ts reads this module too, for the upload
// origin in the Content Security Policy. The keys stay in ./r2.ts. Kept free of `@/` imports and of
// "server-only" for that reason (rule 4: the R2 settings are read here and in ./r2.ts only, lint
// enforced).
//
// Deployments: R2_ACCOUNT_ID and R2_BUCKET (https://<account>.r2.cloudflarestorage.com, region auto).
// Local development, CI, and e2e: R2_ENDPOINT points at local Supabase Storage's S3 endpoint and
// R2_REGION is its region, so the same signed requests run against a local stand-in.

export type R2Location = { endpoint: URL; region: string; bucket: string };

type Env = Record<string, string | undefined>;

const ACCOUNT_ID = /^[0-9a-f]{32}$/;
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/** The configured location, or null when media storage is not configured on this build. */
export function r2Location(env: Env = process.env): R2Location | null {
  const bucket = env.R2_BUCKET?.trim();
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const override = env.R2_ENDPOINT?.trim();
  if (!bucket || (!accountId && !override)) return null;
  if (!BUCKET.test(bucket)) throw new Error("R2_BUCKET is not a bucket name.");

  let endpoint: URL;
  if (override) {
    endpoint = new URL(override);
    if (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") {
      throw new Error("R2_ENDPOINT must be an http(s) URL.");
    }
  } else {
    if (!ACCOUNT_ID.test(accountId ?? "")) throw new Error("R2_ACCOUNT_ID is not an account id.");
    endpoint = new URL(`https://${accountId}.r2.cloudflarestorage.com`);
  }
  return { endpoint, region: env.R2_REGION?.trim() || "auto", bucket };
}

/** The origin browsers upload to (the CSP's connect-src), or null when not configured. */
export function r2UploadOrigin(env: Env = process.env): string | null {
  return r2Location(env)?.endpoint.origin ?? null;
}
