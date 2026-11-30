#!/usr/bin/env node
// `npm run admin:reset-two-step -- --env <env file> --email <email> [--production]`
// Spec 0011 AC-8: restores an admin who lost their authenticator, run by the owner. Same safety as
// admin:create: prints the target Supabase host and refuses a non local host unless --production is
// passed. Refuses an unknown email or a login that is not an admin. Then, in this order: deletes
// every factor of that user (Supabase Auth admin API), ends every session of that user
// (api.end_user_sessions), and only after both succeed writes the audit entry
// `staff.two_step_reset` (api.record_two_step_reset, which also refuses while anything is left).
// A failure names the step; running it again is safe. The admin sets up a new authenticator at their
// next sign in. An access token already issued stays valid until it expires (about one hour).
// Documented exception to the rule 4 lint rules: plain Node cannot load the server-only door.

import { parseArgs } from "node:util";
import { createClient } from "@supabase/supabase-js";
import { checkTarget, CliError, readTarget } from "./admin-create.mjs";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validates the command line. Throws CliError with a result code. */
export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      env: { type: "string" },
      email: { type: "string" },
      production: { type: "boolean", default: false },
    },
    strict: true,
  });
  if (!values.env) throw new CliError("missing_env", "Pass --env <env file>.");
  const email = (values.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) {
    throw new CliError("invalid_email", "Pass a valid --email.");
  }
  return { envFile: values.env, email, production: values.production };
}

class StepError extends Error {
  constructor(step, detail) {
    super(`Step "${step}" failed (${detail}). Nothing after it ran; you can run the script again.`);
    this.code = "step_failed";
    this.step = step;
  }
}

/**
 * The reset itself, given a secret key client. `log` prints one line per finished step. Returns the
 * user id and how many factors and sessions were removed.
 */
export async function resetTwoStep(supabase, email, log = () => {}) {
  const { data: staff, error: lookupError } = await supabase
    .from("staff_members")
    .select("user_id, role")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) throw new StepError("find the login", lookupError.code ?? "unknown");
  if (!staff) throw new CliError("not_found", `${email} has no staff login.`);
  if (staff.role !== "admin") {
    throw new CliError("not_admin", `${email} is not an admin; two step login is for admins only.`);
  }
  const userId = staff.user_id;

  const { data: listed, error: listError } = await supabase.auth.admin.mfa.listFactors({ userId });
  if (listError) throw new StepError("list factors", listError.code ?? "unknown");
  for (const factor of listed.factors) {
    const { error } = await supabase.auth.admin.mfa.deleteFactor({ userId, id: factor.id });
    if (error) throw new StepError("delete factors", error.code ?? "unknown");
  }
  log(`Deleted ${listed.factors.length} authenticator factor(s).`);

  const { data: ended, error: endError } = await supabase
    .schema("api")
    .rpc("end_user_sessions", { p_user_id: userId });
  if (endError) throw new StepError("end sessions", endError.message ?? endError.code ?? "unknown");
  log(`Ended ${ended} session(s).`);

  const { error: auditError } = await supabase.schema("api").rpc("record_two_step_reset", {
    p_user_id: userId,
    p_factors_removed: listed.factors.length,
    p_sessions_ended: ended,
  });
  if (auditError) {
    // The entry is refused while a factor or session exists, so it must be written before the
    // admin signs in again (G2 review, slice minor 5).
    throw new StepError(
      "write the audit entry",
      `${auditError.message ?? auditError.code ?? "unknown"}; run the script again before the admin signs in again`,
    );
  }
  log("Recorded staff.two_step_reset in the audit log.");

  return { userId, factors: listed.factors.length, sessions: ended };
}

if (import.meta.main) {
  try {
    const options = parseCli(process.argv.slice(2));
    const { url, secretKey } = readTarget(options.envFile);
    console.log(`Target Supabase: ${new URL(url).host}`);
    const { host } = checkTarget(url, options.production);
    const supabase = createClient(url, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    await resetTwoStep(supabase, options.email, (line) => console.log(line));
    console.log(
      `Reset two step login for ${options.email} on ${host}. They set up a new authenticator at their next sign in.`,
    );
  } catch (error) {
    const code = error instanceof CliError || error instanceof StepError ? `${error.code}: ` : "";
    console.error(
      `admin:reset-two-step failed. ${code}${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
