#!/usr/bin/env node
// `npm run admin:create -- --env <env file> --email <email> --name <name> [--production]`
// Spec 0002 AC-15: creates an admin login (the first one on a new project), run by the owner. Prints
// the target Supabase host, refuses a non local host unless --production is passed, prints the
// temporary password once, and is recorded in the audit log as `system` (it uses the secret key).
// Documented exception to the rule 4 lint rules: plain Node cannot load the server-only door.

import { readFileSync } from "node:fs";
import { parseArgs, parseEnv } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { generateTemporaryPassword } from "../src/lib/auth/temporary-password.ts";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class CliError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Validates the command line. Throws CliError with a result code. */
export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      env: { type: "string" },
      email: { type: "string" },
      name: { type: "string" },
      production: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (!values.env) throw new CliError("missing_env", "Pass --env <env file>.");
  const email = (values.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) {
    throw new CliError("invalid_email", "Pass a valid --email.");
  }
  const name = (values.name ?? "").trim();
  if (name === "" || name.length > 80) {
    throw new CliError("invalid_display_name", "Pass --name (1 to 80 characters).");
  }
  return { envFile: values.env, email, name, production: values.production };
}

/** The target host, and whether this run may touch it. */
export function checkTarget(url, production) {
  const { hostname, host } = new URL(url);
  const local = LOCAL_HOSTS.has(hostname);
  if (!local && !production) {
    throw new CliError(
      "production_not_confirmed",
      `${host} is not local. Run again with --production if you really mean this project.`,
    );
  }
  return { host, local };
}

/** The env file's Supabase URL and secret key (also used by admin:reset-two-step). */
export function readTarget(envFile) {
  const env = parseEnv(readFileSync(envFile, "utf8"));
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new CliError(
      "missing_env",
      `${envFile} must define NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY.`,
    );
  }
  return { url, secretKey };
}

async function createAdmin({ envFile, email, name, production }) {
  const { url, secretKey } = readTarget(envFile);
  console.log(`Target Supabase: ${new URL(url).host}`);
  const { host } = checkTarget(url, production);

  const supabase = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: existing, error: lookupError } = await supabase
    .from("staff_members")
    .select("user_id")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) throw new Error(`Checking the email failed (${lookupError.code}).`);
  if (existing) throw new CliError("email_in_use", `${email} already has a staff account.`);

  const temporaryPassword = generateTemporaryPassword();
  const { data: created, error: createError } = await supabase.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
  });
  if (createError) {
    if (createError.code === "email_exists") {
      // Spec 0012 AC-11: a tourist's email can never become a staff login.
      const { data: tourist, error: touristError } = await supabase
        .schema("api")
        .rpc("is_tourist_email", { p_email: email });
      if (touristError) throw new Error(`Checking the email failed (${touristError.code}).`);
      if (tourist) {
        throw new CliError("tourist_account", "This email already has a tourist account.");
      }
      throw new CliError("email_in_use", `${email} already has an auth user.`);
    }
    throw new Error(`Creating the auth user failed (${createError.code ?? "unknown"}).`);
  }

  const { error: insertError } = await supabase.from("staff_members").insert({
    user_id: created.user.id,
    role: "admin",
    email,
    display_name: name,
    must_change_password: true,
    password_issued_at: new Date().toISOString(),
  });
  if (insertError) {
    await supabase.auth.admin.deleteUser(created.user.id);
    throw new Error(
      `Saving the staff account failed (${insertError.code}); the auth user was removed.`,
    );
  }

  return { host, temporaryPassword };
}

if (import.meta.main) {
  try {
    const options = parseCli(process.argv.slice(2));
    const { host, temporaryPassword } = await createAdmin(options);
    console.log(`Created admin ${options.email} on ${host}.`);
    console.log(
      `Temporary password (shown once, must be changed at first sign in): ${temporaryPassword}`,
    );
  } catch (error) {
    const code = error instanceof CliError ? `${error.code}: ` : "";
    console.error(
      `admin:create failed. ${code}${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
