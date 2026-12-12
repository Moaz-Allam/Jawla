"use client";

import { useLocale, useTranslations } from "next-intl";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";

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
