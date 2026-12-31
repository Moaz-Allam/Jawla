#!/usr/bin/env node
// `npm run test:e2e [-- --skip-build] [-- <playwright args>]` (spec 0002 build plan task 12).
// Starts local Supabase if needed, then runs `next build` and Playwright (which runs `next start`)
// with the LOCAL Supabase values as process variables. Process values win over env files, so a
// developer's cloud values are never used. Analytics and error reporting are switched off for the
// run, and the seeded accounts get random per run passwords passed only through process variables.
// CI uses this same wrapper. `--skip-build` reuses a build only if this script made it for the
// same local Supabase (a marker in .next/, which any other `next build` wipes).

import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { localMediaEnv, readLocalSupabase } from "./lib/local-supabase.mjs";

// Storage stays on: the trip journeys upload photos to the `media` bucket (spec 0003), through its
// S3 endpoint, the local stand-in for Cloudflare R2 (spec 0027).
function localSupabase() {
  try {
    return readLocalSupabase();
  } catch {
    console.log("Starting local Supabase…");
    execSync(
      "npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,postgres-meta,mailpit",
      { stdio: "inherit" },
    );
    return readLocalSupabase();
  }
}

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const playwrightArgs = args.filter((arg) => arg !== "--skip-build");

const local = localSupabase();
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: local.url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.publishableKey,
  SUPABASE_SECRET_KEY: local.secretKey,
  // Spec 0027: uploads are signed for local Supabase Storage's S3 endpoint, never the real R2.
  ...localMediaEnv(local),
  // Empty values still take precedence over .env files: no errors or source maps leave.
  // Spec 0010 AC-4: PostHog runs in the browser with a fake token, and the `/ingest` proxy goes to
  // the local sink (e2e/support/ingest-sink.mjs); no host, so the server client stays off.
  NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_e2e_local_only",
  NEXT_PUBLIC_POSTHOG_HOST: "",
  LEAL_E2E_INGEST: `http://127.0.0.1:${process.env.E2E_INGEST_PORT ?? 3199}`,
  // Spec 0010 AC-2: a fixed test support number, never the real one.
  NEXT_PUBLIC_SUPPORT_WHATSAPP: "201000000099",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
  E2E_ADMIN_PASSWORD: randomBytes(18).toString("base64url"),
  E2E_AGENCY_PASSWORD: randomBytes(18).toString("base64url"),
  // Spec 0022: the review request route answers this bearer only (random per run, never a file).
  CRON_SECRET: randomBytes(24).toString("base64url"),
  // Spec 0004 slice 05: the fake payment provider and the email outbox (never XPay or Resend from a
  // test run, whatever a developer's env files say), and return URLs on the test server's own host so
  // the checkout cookie travels (cookies are per host).
  PAYMENT_PROVIDER: "fake",
  // Spec 0029: saved cards are off by default; the journeys run them against the fake provider only.
  SAVED_CARDS: "on",
  // Spec 0038: the trip helper on, with the fake AI only: no test ever calls a model.
  TRIP_HELPER: "on",
  AI_PROVIDER: "fake",
  EMAIL_PROVIDER: "outbox",
  EMAIL_OUTBOX_DIR: ".outbox",
  LOCAL_APP_ORIGIN: `http://127.0.0.1:${process.env.E2E_PORT ?? 3100}`,
  // A production build on this machine, not a deployment: local fallbacks are allowed (site.ts).
  LEAL_LOCAL_RUN: "1",
};

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", env, shell: true });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status === 0;
}

const MARKER = ".next/e2e-build.json";

function reusableBuild() {
  if (!existsSync(MARKER)) return false;
  try {
    return JSON.parse(readFileSync(MARKER, "utf8")).supabaseUrl === local.url;
  } catch {
    return false;
  }
}

function build() {
  if (!run("npx", ["next", "build"])) return false;
  writeFileSync(
    MARKER,
    JSON.stringify({ supabaseUrl: local.url, builtAt: new Date().toISOString() }),
  );
  return true;
}

if (skipBuild && !reusableBuild()) {
  console.error(
    "--skip-build: the current build wasn't made by `npm run test:e2e` for this local Supabase. Run without --skip-build.",
  );
  process.exitCode = 1;
} else if (skipBuild || build()) {
  run("npx", ["playwright", "test", ...playwrightArgs]);
}
