"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireStaff } from "@/lib/auth/session";
import { dbError } from "@/lib/db/errors";
import { logger } from "@/lib/observability/logger";
import { agencyPlacesSchema } from "./schemas";

// "Places we work in" (spec 0032 AC-6), saved with the agency's own session: the function finds the
// agency by the caller and audits the change (rule 7).

export async function saveMyPlaces(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = agencyPlacesSchema.safeParse({ destinationIds: formData.getAll("place") });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const { data, error } = await guard.supabase
    .schema("api")
    .rpc("save_my_agency_places", { p_destination_ids: parsed.data.destinationIds });
  if (error) {
    const known = dbError(error);
    if (known) return fail(known.code);
    if (error.code === "42501") return fail("forbidden");
    throw new Error(`saveMyPlaces failed (${error.code ?? "unknown"}).`);
  }
  logger.info("agency.places_saved", { changed: data ?? 0 });
  revalidatePath("/portal", "layout");
  return ok(undefined);
}
