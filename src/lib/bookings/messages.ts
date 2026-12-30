import type { useTranslations } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import type { DbErrorDetail } from "@/lib/db/errors";
import { formatNumber, localeTag } from "@/lib/trips/format";

// Brief §37 messages for checkout refusals (spec 0004 codes table): plain, actionable, with the real
// numbers from the refusal's detail. Strings live under `checkout.errors` in messages/*.json.

export type ReserveError = { ok: false; code: string; detail?: DbErrorDetail };

type CheckoutT = ReturnType<typeof useTranslations<"checkout">>;

const SIMPLE = new Set([
  "bot_check_failed",
  "departure_closed",
  "invalid_travelers",
  "children_not_allowed",
  "hold_expired",
  "invalid_state",
  "invalid_name",
  "invalid_email",
  "invalid_phone",
  "invalid_nationality",
  "payment_window_too_short",
  "payment_unavailable",
  // spec 0033 (custom trips)
  "offer_gone",
  // spec 0032 (promo codes)
  "promo_invalid",
  "promo_not_started",
  "promo_ended",
  "promo_not_for_trip",
  "promo_not_eligible",
  "promo_changed",
  "promo_too_small",
]);

export function reserveErrorMessage(t: CheckoutT, error: ReserveError, locale: AppLocale): string {
  const detail = error.detail ?? {};
  if (SIMPLE.has(error.code)) return t(`errors.${error.code}` as Parameters<CheckoutT>[0]);

  switch (error.code) {
    case "rate_limited": {
      const minutes = Number(detail.minutes ?? 10);
      return t("errors.rate_limited", { count: minutes, minutes: formatNumber(minutes, locale) });
    }
    case "too_many_holds": {
      const retryAt = typeof detail.retry_at === "string" ? Date.parse(detail.retry_at) : NaN;
      if (Number.isNaN(retryAt)) return t("errors.too_many_holds_later");
      // The tourist's own clock: "try again at 14:32".
      const time = new Intl.DateTimeFormat(localeTag(locale), {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(retryAt));
      return t("errors.too_many_holds", { time });
    }
    case "seats_unavailable": {
      // Spec 0019: no seat count where a customer looks; only whether any seat is left.
      const available = Number(detail.available ?? 0);
      return available > 0 ? t("errors.seats_unavailable") : t("errors.sold_out");
    }
    case "payment_attempts_exhausted": {
      const max = Number(detail.max ?? 3);
      return t("errors.payment_attempts_exhausted", { max: formatNumber(max, locale) });
    }
    default:
      return t("errors.unexpected");
  }
}
