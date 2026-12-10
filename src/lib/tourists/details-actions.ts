"use server";

import { revalidatePath } from "next/cache";
import { fieldErrors, touristDetailsSchema } from "@/lib/bookings/schemas";
import { logger } from "@/lib/observability/logger";
import { saveMyDetails } from "./details";
import { getTouristSession } from "./queries";

// Settings "Your details" (spec 0019 AC-11): the saved name, phone, and nationality the next
// checkout fills in. The checkout rules and messages; written with the tourist's own session.

export type DetailsActionState =
  { ok: true } | { ok: false; code: string; fields?: Record<string, string> } | null;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function saveDetails(
  _previous: DetailsActionState,
  formData: FormData,
): Promise<DetailsActionState> {
  const session = await getTouristSession();
  if (session.status !== "tourist" || !session.email) return { ok: false, code: "not_allowed" };

  const parsed = touristDetailsSchema.safeParse({
    fullName: text(formData, "fullName"),
    phone: text(formData, "phone"),
    nationality: text(formData, "nationality"),
  });
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error);
    return { ok: false, code: Object.values(fields)[0] ?? "invalid_input", fields };
  }

  try {
    const saved = await saveMyDetails(parsed.data);
    if (!saved.ok) return { ok: false, code: saved.code };
  } catch (error) {
    logger.error("tourist.details_save_failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return { ok: false, code: "unavailable" };
  }
  revalidatePath("/account", "page");
  return { ok: true };
}
