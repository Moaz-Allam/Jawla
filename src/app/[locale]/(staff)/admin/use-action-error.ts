"use client";

import { useTranslations } from "next-intl";

/**
 * Message for an admin action's result code (admin.errors.*), falling back to a generic one. Some
 * messages take values from the refusal's detail (spec 0004: the failing date, the seat floor).
 */
export function useActionError() {
  const t = useTranslations("admin.errors");
  return (code: string, values?: Record<string, string | number>) =>
    t.has(code) ? t(code, values) : t("unexpected");
}
