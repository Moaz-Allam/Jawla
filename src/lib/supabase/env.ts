// Public Supabase settings. NEXT_PUBLIC_* must be referenced literally so Next.js inlines them.
// Read lazily so builds without Supabase env (CI) don't fail at import time.

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

export function supabaseUrl(): string {
  return required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
}

export function supabasePublishableKey(): string {
  return required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

/**
 * A build with no Supabase settings and no deployment behind it: CI's build check. Customer pages
 * are prerendered at build (owner 2026-12-17: cached pages cost no function CPU), so their public
 * reads return nothing here instead of failing the check. Never true on Vercel or a DEPLOY_ENV host, where a missing
 * setting still fails loudly.
 */
export function buildWithoutDatabase(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.VERCEL_ENV || env.DEPLOY_ENV) return false;
  return env.NEXT_PHASE === "phase-production-build" && !env.NEXT_PUBLIC_SUPABASE_URL;
}
