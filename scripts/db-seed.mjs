#!/usr/bin/env node
// `npm run db:seed`: creates the LOCAL dev accounts (spec 0002, build plan task 2): one admin, one
// agency ("Demo Agency"), and its login. Uses the Supabase admin API (never SQL inserts into
// auth.users) and refuses any non local Supabase URL. Safe to run again: existing accounts get a
// fresh password and are re enabled.
//
// Passwords come from SEED_ADMIN_PASSWORD / SEED_AGENCY_PASSWORD when set (the e2e run passes random
// per run values that way); otherwise new random ones are printed once, for local use only.
//
// Spec 0011 AC-10: the local admin also gets a verified authenticator with a FIXED, public test key
// (SEED.admin.totpKey), so local sign ins and e2e journeys can compute its codes. It is written
// straight into the LOCAL auth.mfa_factors (the Auth API has no way to add a verified factor; AC-0
// proved the local column holds the plain base32 key). Local test data only, never a cloud project.
// Documented exception to the rule 4 lint rules: plain Node cannot load the server-only door.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { generateTemporaryPassword } from "../src/lib/auth/temporary-password.ts";
import { readLocalSupabase } from "./lib/local-supabase.mjs";

export const SEED = {
  admin: {
    email: "admin@leal.local",
    displayName: "Local Admin",
    // Public test key for the LOCAL admin's authenticator (base32, 20 bytes). Add it to an
    // authenticator app as a "key" entry to sign in locally; e2e computes codes from it.
    totpKey: "LEALLOCALADMINONLYTESTKEY2345672",
    totpFactorId: "5eed0000-0000-4000-8000-00000000a0a1",
  },
  agency: { slug: "demo-agency", name: "Demo Agency", nameAr: "وكالة تجريبية" },
  agencyUser: { email: "agency@leal.local", displayName: "Demo Agency Staff" },
};

async function findUserId(admin, email) {
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const user = data.users.find((u) => u.email === email);
    if (user) return user.id;
    if (data.users.length < 200) return null;
  }
}

async function ensureAuthUser(admin, email, password) {
  const existing = await findUserId(admin, email);
  if (existing) {
    const { error } = await admin.auth.admin.updateUserById(existing, {
      password,
      ban_duration: "none",
    });
    if (error) throw error;
    return existing;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) throw error;
  return data.user.id;
}

async function ensureStaff(admin, row) {
  // Upsert as `system`: the guard lets scripts create accounts that need no password change.
  const { error } = await admin
    .from("staff_members")
    .upsert(
      { ...row, must_change_password: false, disabled_at: null, disabled_reason: null },
      { onConflict: "user_id" },
    );
  if (error) throw error;
}

/** One SQL statement against the LOCAL database only (`--local` never reaches a linked project). */
function localSql(sql) {
  const dir = mkdtempSync(join(tmpdir(), "leal-seed-"));
  const file = join(dir, "seed.sql");
  try {
    writeFileSync(file, sql);
    execFileSync("npx", ["supabase", "db", "query", "--local", "-f", file], {
      stdio: ["ignore", "ignore", "pipe"],
      shell: process.platform === "win32",
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The local admin's only factor: the fixed verified authenticator (any other is removed). */
function seedAdminFactor(userId) {
  if (!/^[0-9a-f-]{36}$/.test(userId)) throw new Error("Unexpected user id.");
  localSql(`do $$
begin
  delete from auth.mfa_factors where user_id = '${userId}' and id <> '${SEED.admin.totpFactorId}';
  insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
  values ('${SEED.admin.totpFactorId}', '${userId}', 'Local admin (seeded)', 'totp', 'verified', now(), now(), '${SEED.admin.totpKey}')
  on conflict (id) do update set user_id = excluded.user_id, status = 'verified', secret = excluded.secret, updated_at = now();
end
$$;`);
}

/** A secret key client for the LOCAL stack only (refuses any other URL). */
export function localAdminClient() {
  const local = readLocalSupabase();
  return createClient(local.url, local.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * A publishable key client for the LOCAL stack, with no stored session: e2e checks that call Supabase
 * Auth directly, as a person holding only a password would (spec 0011 AC-0).
 */
export function localPublicClient() {
  const local = readLocalSupabase();
  return createClient(local.url, local.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * The required payout step (spec 0028) with sample details nobody owns, so journeys start with the
 * portal open. The function is the one the portal's own save uses.
 */
async function seedPayoutDetails(admin, userId) {
  const { error } = await admin.schema("api").rpc("save_agency_payout_details", {
    p_user_id: userId,
    p_method: "vodafone_cash",
    p_provider: "",
    p_account_name: "Sample Agency",
    p_account: "01000000000",
  });
  if (error) throw error;
}

/**
 * A fresh agency with an active login that needs no password change. For e2e journeys, which each
 * create their own agency so they can run in parallel and change data freely. `payout: false` leaves the
 * required payout step (spec 0028) open.
 */
export async function seedAgencyWithLogin({
  slug,
  name,
  email,
  displayName,
  password,
  payout = true,
}) {
  const admin = localAdminClient();
  const { data: agency, error } = await admin
    .from("agencies")
    .insert({ slug, name })
    .select("id")
    .single();
  if (error) throw error;
  const userId = await ensureAuthUser(admin, email, password);
  await ensureStaff(admin, {
    user_id: userId,
    role: "agency",
    agency_id: agency.id,
    email,
    display_name: displayName,
  });
  if (payout) await seedPayoutDetails(admin, userId);
  return { agencyId: agency.id, userId };
}

/**
 * A fresh admin login with no authenticator and no pending password change (spec 0011 AC-10), for
 * the e2e setup journey. Signing in sends it through authenticator setup.
 */
export async function seedAdminLogin({ email, displayName, password }) {
  const admin = localAdminClient();
  const userId = await ensureAuthUser(admin, email, password);
  await ensureStaff(admin, {
    user_id: userId,
    role: "admin",
    agency_id: null,
    email,
    display_name: displayName,
  });
  return { userId };
}

export async function seed({ adminPassword, agencyPassword } = {}) {
  const admin = localAdminClient();

  const passwords = {
    admin: adminPassword ?? generateTemporaryPassword(),
    agency: agencyPassword ?? generateTemporaryPassword(),
  };

  const adminId = await ensureAuthUser(admin, SEED.admin.email, passwords.admin);
  await ensureStaff(admin, {
    user_id: adminId,
    role: "admin",
    agency_id: null,
    email: SEED.admin.email,
    display_name: SEED.admin.displayName,
  });
  seedAdminFactor(adminId);

  const { data: agency, error: agencyError } = await admin
    .from("agencies")
    .upsert(
      {
        slug: SEED.agency.slug,
        name: SEED.agency.name,
        name_ar: SEED.agency.nameAr,
        disabled_at: null,
        disabled_reason: null,
      },
      { onConflict: "slug" },
    )
    .select("id")
    .single();
  if (agencyError) throw agencyError;

  const agencyUserId = await ensureAuthUser(admin, SEED.agencyUser.email, passwords.agency);
  await ensureStaff(admin, {
    user_id: agencyUserId,
    role: "agency",
    agency_id: agency.id,
    email: SEED.agencyUser.email,
    display_name: SEED.agencyUser.displayName,
  });
  await seedPayoutDetails(admin, agencyUserId);

  // Sample display currency rates (spec 0005 slice 06b; all 31 since spec 0016, which the database
  // requires), so local pages can show estimates without the hourly job (cloud only): the 2026-12-06
  // feed, with the earlier USD, EUR, and GBP samples. An older update time is ignored.
  const now = new Date();
  const { error: ratesError } = await admin.schema("api").rpc("apply_fx_rates", {
    p_rates: SAMPLE_RATES,
    p_source_updated_at: now.toISOString(),
    p_source_next_update_at: new Date(now.getTime() + 86_400_000).toISOString(),
  });
  if (ratesError && ratesError.message !== "rate_out_of_range") throw ratesError;

  return passwords;
}

// Units per EGP times 10^10, one per configured display currency (`platform.displayCurrencies`).
const SAMPLE_RATES = {
  AED: 681080000,
  AUD: 281590000,
  BHD: 69730000,
  BRL: 1052120000,
  CAD: 264500000,
  CHF: 158280000,
  CNY: 1239930000,
  CZK: 4177030000,
  DKK: 1281210000,
  EUR: 175000000,
  GBP: 150000000,
  HUF: 63393530000,
  INR: 17245390000,
  JOD: 131490000,
  JPY: 29843600000,
  KRW: 244848020000,
  KWD: 57990000,
  KZT: 85054690000,
  MAD: 1874090000,
  NOK: 1839390000,
  OMR: 71310000,
  PLN: 762620000,
  QAR: 675050000,
  RON: 916870000,
  RUB: 15380220000,
  SAR: 695450000,
  SEK: 1924440000,
  TRY: 9451930000,
  UAH: 8390360000,
  USD: 190000000,
  ZAR: 3227120000,
};

// Run directly: `npm run db:seed`
if (import.meta.main) {
  const fromEnv = {
    adminPassword: process.env.SEED_ADMIN_PASSWORD || undefined,
    agencyPassword: process.env.SEED_AGENCY_PASSWORD || undefined,
  };
  try {
    const passwords = await seed(fromEnv);
    console.log("Seeded local accounts (local database only):");
    console.log(
      `  admin   ${SEED.admin.email}${fromEnv.adminPassword ? "" : `  password: ${passwords.admin}`}`,
    );
    console.log(
      `          authenticator key (local test key, add it to your app): ${SEED.admin.totpKey}`,
    );
    console.log(
      `  agency  ${SEED.agencyUser.email}${fromEnv.agencyPassword ? "" : `  password: ${passwords.agency}`}`,
    );
  } catch (error) {
    console.error(`Seeding failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
