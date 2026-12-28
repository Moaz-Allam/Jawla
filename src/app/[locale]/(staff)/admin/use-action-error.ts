"use client";

import { useLocale, useTranslations } from "next-intl";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { formatLocalDate } from "@/lib/departures/time";
import { formatNumber } from "@/lib/trips/format";

/**
 * Message for an admin action's result code (admin.errors.*), falling back to a generic one. Some
 * messages take values from the refusal's detail (spec 0004: the failing date, the seat floor).
 */
export function useActionError() {
  const t = useTranslations("admin.errors");
  const locale = useLocale() as AppLocale;
  return (code: string, values?: Record<string, string | number>) =>
    t.has(code) ? t(code, { brand: brand.name[locale], ...values }) : t("unexpected");
}

/** The same text for a refused publish, with the date and seats some refusals name (spec 0031). */
export function useRefusalText() {
  const message = useActionError();
  const locale = useLocale() as AppLocale;
  return (refusal: { code: string; detail?: Record<string, string | number> }) =>
    message(refusal.code, {
      date: typeof refusal.detail?.date === "string" ? formatLocalDate(refusal.detail.date) : "",
      seats: formatNumber(Number(refusal.detail?.seats ?? 0), locale),
      min: formatNumber(Number(refusal.detail?.min ?? 0), locale),
      time: String(refusal.detail?.time ?? ""),
    });
}
