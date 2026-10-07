#!/usr/bin/env node
// `npm run test:e2e [-- --skip-build] [-- <playwright args>]` (spec 0002 build plan task 12).
// Starts local Supabase if needed, then runs `next build` and Playwright (which runs `next start`)
// with the LOCAL Supabase values as process variables. Process values win over .env files, so a
// developer's .env.local (cloud values) is never used. Analytics and error reporting are switched
// off for the run, and the seeded accounts get random per run passwords passed only through process
// variables. CI uses this same wrapper.

import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readLocalSupabase } from "./lib/local-supabase.mjs";

function localSupabase() {
  try {
    return readLocalSupabase();
  } catch {
    console.log("Starting local Supabase…");
    execSync(
      "npx supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,realtime,storage-api,postgres-meta,mailpit",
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
  // Empty values still take precedence over .env files: no events, errors, or source maps leave.
  NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "",
  NEXT_PUBLIC_SENTRY_DSN: "",
  SENTRY_AUTH_TOKEN: "",
  E2E_ADMIN_PASSWORD: randomBytes(18).toString("base64url"),
  E2E_AGENCY_PASSWORD: randomBytes(18).toString("base64url"),
};

function run(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", env, shell: true });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status === 0;
}

if (skipBuild || run("npx", ["next", "build"])) {
  run("npx", ["playwright", "test", ...playwrightArgs]);
}
