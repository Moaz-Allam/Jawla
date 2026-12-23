"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getPaymentProvider } from "@/lib/payments";
import { raiseAlert } from "@/lib/observability/alerts";
import { localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { signInPath } from "./paths";
import { getTouristSession, touristUserId } from "./queries";
import { customerRef } from "./saved-cards";

export type RemoveCardState = { ok: true } | { ok: false } | null;

/**
 * Spec 0029 AC-A6: removes one of the signed in tourist's own cards. The provider forgets it first; only
 * then does our row go, so a card is never shown as removed while the payment page still offers it.
 */
export async function removeSavedCard(
  _previous: RemoveCardState,
  formData: FormData,
): Promise<RemoveCardState> {
  const locale = formData.get("locale") === "ar" ? "ar" : "en";
  const session = await getTouristSession();
  const userId = await touristUserId();
  if (session.status !== "tourist" || !session.email || !userId) {
    redirect(signInPath(locale, localePath(locale, "/account")));
  }
  const cardId = z.uuid().safeParse(formData.get("cardId"));
  if (!cardId.success) return { ok: false };

  let stage = "read";
  try {
    const api = createAdminClient().schema("api");
    const owner = { p_card_id: cardId.data, p_user_id: userId };
    const { data, error } = await api.rpc("saved_card_reference", owner);
    if (error) throw new Error(`Reading the card failed (${error.code ?? "unknown"}).`);
    const card = data?.[0];
    if (card) {
      stage = "provider";
      const provider = getPaymentProvider();
      if (card.provider !== provider.name) throw new Error("The card belongs to another provider.");
      await provider.removeCard({
        customerRef: customerRef(userId),
        methodId: card.provider_method_id,
      });
      stage = "forget";
      const forgotten = await api.rpc("forget_saved_card", owner);
      if (forgotten.error) {
        throw new Error(`Forgetting the card failed (${forgotten.error.code ?? "unknown"}).`);
      }
    }
  } catch (error) {
    raiseAlert(
      "Removing a saved card failed",
      { stage, error: error instanceof Error ? error.message : "unknown" },
      "error",
    );
    return { ok: false };
  }
  revalidatePath("/account", "page");
  return { ok: true };
}
