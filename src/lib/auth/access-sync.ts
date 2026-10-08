import "server-only";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasEffectiveAccess } from "./access";

// Spec 0002 AC-9: the database stops returning staff data the moment an account or agency is
// disabled; this then bans the auth user too, so sign in and token refresh fail. Runs after the
// change is committed and reads effective access back from the database, so running it again
// always converges (a failed call is reported as ban_sync_failed and simply retried).

const BANNED = "876000h"; // about 100 years: Supabase Auth has no "forever"

/** Re syncs each user's auth ban with their effective access. Returns false if any call failed. */
export async function syncAccessBans(userIds: string[]): Promise<boolean> {
  if (userIds.length === 0) return true;
  const admin = createAdminClient();

  const { data: rows, error } = await admin
    .from("staff_members")
    .select("user_id, role, disabled_at, agency:agencies(disabled_at)")
    .in("user_id", userIds);
  if (error) {
    logger.error("access sync: reading staff rows failed", { code: error.code });
    return false;
  }

  let allSynced = true;
  for (const userId of userIds) {
    const row = rows.find((r) => r.user_id === userId);
    const active = row ? hasEffectiveAccess(row) : false;
    const { error: banError } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: active ? "none" : BANNED,
    });
    if (banError) {
      allSynced = false;
      logger.error("access sync: updating the auth ban failed", {
        userId,
        active,
        code: banError.code ?? "unknown",
      });
    }
  }
  return allSynced;
}
