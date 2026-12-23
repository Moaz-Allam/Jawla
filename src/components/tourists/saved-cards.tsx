import { getTranslations } from "next-intl/server";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { AppLocale } from "@/i18n/routing";
import { cardBrand, cardExpiry } from "@/lib/tourists/card-label";
import { removeSavedCard } from "@/lib/tourists/saved-card-actions";
import type { SavedCard } from "@/lib/tourists/saved-cards";

// Settings "Saved cards" (spec 0029 part A): the type, last 4 digits, and expiry of each card the
// tourist chose to keep, each with a Remove that asks first. There is no "add": a card is saved while
// paying, on the provider's page, so its number never reaches Leal.

export async function SavedCards({ locale, cards }: { locale: AppLocale; cards: SavedCard[] }) {
  const t = await getTranslations({ locale, namespace: "touristAccount.settings" });
  if (cards.length === 0) return <p className="text-small text-ink">{t("cards.none")}</p>;
  return (
    <ul data-ph-mask className="ph-no-capture flex flex-col gap-3">
      {cards.map((card) => {
        const name = { brand: cardBrand(card.brand), last4: `\u2066${card.last4}\u2069` };
        return (
          <li
            key={card.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-surface p-4"
          >
            <p className="flex flex-col">
              <span className="text-body font-semibold text-ink">{t("cards.ending", name)}</span>
              <span className="text-small text-ink-muted">
                {t("cards.expires", { date: `\u2066${cardExpiry(card)}\u2069` })}
              </span>
            </p>
            <ConfirmDialog
              triggerLabel={t("cards.remove")}
              triggerAriaLabel={t("cards.removeLabel", name)}
              title={t("cards.removeTitle")}
              confirmLabel={t("cards.remove")}
              cancelLabel={t("cancel")}
              action={removeSavedCard}
              fields={{ locale, cardId: card.id }}
              errorText={t("cards.failed")}
            >
              <p>{t("cards.removeBody", name)}</p>
            </ConfirmDialog>
          </li>
        );
      })}
    </ul>
  );
}
