import "server-only";
import { logger } from "@/lib/observability/logger";
import type { createClient } from "@/lib/supabase/server";

type UserClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Spec 0011 AC-7: records `staff.two_step_enrolled` for the caller's verified authenticator, through
 * api.record_two_step_enrolled() with the admin's own session (the database checks aal2 and writes
 * one row per factor however often it is called). Called right after setup and by the admin layout
 * on every admin page load, so a tab closed between the verify and the first call still gets its
 * entry. A failure is logged, never shown: the admin already passed the check.
 */
export async function recordTwoStepEnrolled(supabase: UserClient): Promise<boolean> {
  const { error } = await supabase.schema("api").rpc("record_two_step_enrolled");
  if (error) {
    logger.warn("Recording the two step setup failed", { code: error.code ?? "unknown" });
    return false;
  }
  return true;
}
