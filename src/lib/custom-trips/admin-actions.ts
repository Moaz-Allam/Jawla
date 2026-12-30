"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireAdmin } from "@/lib/auth/session";
import { dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { customTripsSwitchSchema } from "./schemas";

// The Custom trips switch (spec 0033 AC-25): off, test with one agency, or on. The update runs under
// the admin's own session; the site settings trigger audits it (rule 7).

export async function setCustomTrips(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireAdmin();
  if (!guard.ok) return guard;
  const parsed = customTripsSwitchSchema.safeParse({
    mode: formData.get("mode"),
    testAgencyId: formData.get("testAgencyId") ?? "",
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .from("site_settings")
    .update({
      custom_trips: parsed.data.mode,
      custom_trips_test_agency_id: parsed.data.testAgencyId,
    })
    .eq("id", true)
    .select("custom_trips");
  if (error) {
    const known = dbError(error);
    if (known) return fail(known.code);
    if (error.code === "42501") return fail("forbidden");
    if (error.code === "23503") return fail("not_found");
    throw new Error(`setCustomTrips failed (${error.code ?? "unknown"}).`);
  }
  if (!data || data.length !== 1) return fail("forbidden");
  logger.info("site_settings.custom_trips", { mode: parsed.data.mode });
  revalidatePath("/admin", "layout");
  revalidatePath("/portal", "layout");
  return ok(undefined);
}
