// Seeds the local accounts the staff journeys sign in with (spec 0002 build plan task 12). Refuses to
// run unless the app under test points at a LOCAL Supabase, and takes the passwords only from process
// variables set by scripts/e2e.mjs (random per run, never written to a file).

// @ts-expect-error plain Node module without type declarations
import { assertLocalUrl } from "../scripts/lib/local-supabase.mjs";
// @ts-expect-error plain Node module without type declarations
import { seed } from "../scripts/db-seed.mjs";
import { localSql } from "./support/db";

export default async function globalSetup() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const adminPassword = process.env.E2E_ADMIN_PASSWORD;
  const agencyPassword = process.env.E2E_AGENCY_PASSWORD;
  if (!url || !adminPassword || !agencyPassword) {
    throw new Error("Run the e2e suite through `npm run test:e2e` (scripts/e2e.mjs).");
  }
  assertLocalUrl(url);
  await seed({ adminPassword, agencyPassword });
  // Spec 0022: reviews are on for the whole run, so every journey sees the same pages (the switch
  // is one site setting and journeys run in parallel; its off state is tested in pgTAP `170`).
  localSql("update public.site_settings set reviews_enabled = true where id;");
}
