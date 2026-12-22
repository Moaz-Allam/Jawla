"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { firstIssueCode } from "@/lib/auth/schemas";
import { requireStaff } from "@/lib/auth/session";
import { notifySecurityChange } from "@/lib/auth/staff-mail";
import { dbErrorCode } from "@/lib/db/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyPassword } from "@/lib/supabase/verify-password";
import { notifyPayoutChanged } from "./notify";
import { payoutDetailsSchema } from "./schemas";

// Spec 0028: the agency saves how Leal pays it. The password is asked for again and only the secret
// key may write (api.save_agency_payout_details), so an open or copied session alone can never move
// an agency's money. The number is never logged; the audit log keeps its last 4 characters.

export type SavePayoutResult = ActionResult<{ outcome: "created" | "changed" | "unchanged" }>;

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function savePayoutDetails(
  _previous: unknown,
  formData: FormData,
): Promise<SavePayoutResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const { staff } = guard;

  const parsed = payoutDetailsSchema.safeParse({
    method: field(formData, "method"),
    provider: field(formData, "provider"),
    accountName: field(formData, "accountName"),
    account: field(formData, "account"),
    accountAgain: field(formData, "accountAgain"),
  });
  if (!parsed.success) return fail(firstIssueCode(parsed.error));

  const password = field(formData, "currentPassword");
  if (!password) return fail("wrong_current_password");
  const check = await verifyPassword(staff.email, password);
  if (check === "wrong") return fail("wrong_current_password");
  if (check === "rate_limited") return fail("rate_limited");

  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("save_agency_payout_details", {
      p_user_id: staff.userId,
      p_method: parsed.data.method,
      p_provider: parsed.data.provider ?? "",
      p_account_name: parsed.data.accountName,
      p_account: parsed.data.account,
    });
  if (error) {
    const code = dbErrorCode(error);
    if (code) return fail(code);
    throw new Error(`Saving payout details failed (${error.code ?? "unknown"}).`);
  }

  const outcome = data === "created" || data === "changed" ? data : "unchanged";
  if (outcome !== "unchanged") {
    // Both go out after the response and never undo the save.
    notifySecurityChange({
      email: staff.email,
      userId: staff.userId,
      change: "payout_details",
      locale: formData.get("locale") === "ar" ? "ar" : "en",
    });
  }
  if (outcome === "changed" && staff.agency) {
    notifyPayoutChanged({ agencyId: staff.agency.id, agencyName: staff.agency.name });
  }

  revalidatePath("/", "layout");
  return ok({ outcome });
}
