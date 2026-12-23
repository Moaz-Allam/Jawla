import "server-only";
import { createHmac } from "node:crypto";
import { appHmacSecret } from "@/lib/bookings/tokens";
import { getPaymentProvider, savedCardsEnabled } from "@/lib/payments";
import { raiseAlert } from "@/lib/observability/alerts";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { touristUserId } from "./queries";

// Saved cards (spec 0029 part A). The provider keeps the card and offers it on its own payment page;
// Leal stores a reference, the card's type, last 4 digits, and expiry, and can never charge it alone.

export type SavedCard = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
};

/** Our name for the tourist at the provider: says nothing about them, and changes with the account. */
export function customerRef(userId: string, secret: string = appHmacSecret()): string {
  return createHmac("sha256", secret).update(`payment-customer:v1:${userId}`).digest("hex");
}

/** The signed in tourist's own cards, newest first (their session, decided in Postgres). */
export async function loadSavedCards(): Promise<SavedCard[]> {
  return savedCardsEnabled() ? readSavedCards() : [];
}

async function readSavedCards(): Promise<SavedCard[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.schema("api").rpc("my_saved_cards");
  if (error) throw new Error(`Reading saved cards failed (${error.code ?? "unknown"}).`);
  return (data ?? []).map((row) => ({
    id: row.id,
    brand: row.brand,
    last4: row.last4,
    expMonth: row.exp_month,
    expYear: row.exp_year,
  }));
}

/**
 * What the checkout tells the provider about a signed in tourist: only when they ticked "Save this
 * card" or already have one. Never blocks a payment: on any failure it is a plain checkout.
 */
export async function checkoutCustomer(
  userId: string | null,
  saveCard: boolean,
): Promise<{ ref: string; saveCard: boolean } | undefined> {
  if (!userId || !savedCardsEnabled()) return undefined;
  try {
    if (!saveCard && (await loadSavedCards()).length === 0) return undefined;
    return { ref: customerRef(userId), saveCard };
  } catch (error) {
    logger.warn("saved_cards.unavailable", {
      error: error instanceof Error ? error.message : "unknown",
    });
    return undefined;
  }
}

/** Notes on the payment, before the tourist leaves to pay, that its card is to be kept. */
export async function notePaymentSavesCard(paymentId: string, userId: string): Promise<void> {
  const { error } = await createAdminClient()
    .schema("api")
    .rpc("payment_saves_card", { p_payment_id: paymentId, p_user_id: userId });
  if (error) logger.warn("saved_cards.not_noted", { paymentId, code: error.code ?? "unknown" });
}

/**
 * After a payment was confirmed (its work outside the database): when the tourist asked for it, asks
 * the provider which card paid and keeps its reference. Never throws: a card that is not kept costs
 * the tourist some typing, and the booking is already confirmed.
 */
export async function keepPaidCard(paymentId: string): Promise<void> {
  if (!savedCardsEnabled()) return;
  try {
    const supabase = createAdminClient();
    const { data: payment } = await supabase
      .from("payments")
      .select("provider, provider_session_id, save_card_for")
      .eq("id", paymentId)
      .maybeSingle();
    if (!payment?.save_card_for || !payment.provider_session_id) return;
    const provider = getPaymentProvider();
    if (payment.provider !== provider.name) return;
    const { card } = await provider.getCheckout(payment.provider_session_id);
    if (!card) {
      logger.warn("saved_cards.no_card_on_payment", { paymentId });
      return;
    }
    const { error } = await supabase.schema("api").rpc("keep_paid_card", {
      p_payment_id: paymentId,
      p_method_id: card.methodId,
      p_brand: card.brand,
      p_last4: card.last4,
      p_exp_month: card.expMonth,
      p_exp_year: card.expYear,
    });
    if (error) logger.warn("saved_cards.not_kept", { paymentId, code: error.code ?? "unknown" });
  } catch (error) {
    logger.warn("saved_cards.not_kept", {
      paymentId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

type ProviderCards = { customerRef: string; methodIds: string[] };

/**
 * The signed in tourist's cards as the provider names them, for "Delete account". Read even while saved
 * cards are switched off: a card kept earlier must still be forgotten. Never throws.
 */
export async function cardsAtProvider(): Promise<ProviderCards | null> {
  try {
    const userId = await touristUserId();
    if (!userId) return null;
    const cards = await readSavedCards();
    if (cards.length === 0) return null;
    const api = createAdminClient().schema("api");
    const methodIds: string[] = [];
    for (const card of cards) {
      const { data } = await api.rpc("saved_card_reference", {
        p_card_id: card.id,
        p_user_id: userId,
      });
      if (data?.[0]) methodIds.push(data[0].provider_method_id);
    }
    return { customerRef: customerRef(userId), methodIds };
  } catch (error) {
    raiseAlert(
      "Saved cards of a deleted account could not be read",
      { error: error instanceof Error ? error.message : "unknown" },
      "warning",
    );
    return null;
  }
}

/** After the account is deleted: the provider forgets its cards too; a failure alerts the team. */
export async function forgetCardsAtProvider(cards: ProviderCards | null): Promise<void> {
  if (!cards) return;
  let left = 0;
  for (const methodId of cards.methodIds) {
    try {
      await getPaymentProvider().removeCard({ customerRef: cards.customerRef, methodId });
    } catch {
      left += 1;
    }
  }
  if (left > 0) {
    raiseAlert("Saved cards of a deleted account stayed at the provider", { left }, "error");
  }
}
