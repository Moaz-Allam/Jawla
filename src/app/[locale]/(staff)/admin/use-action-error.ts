"use client";

import { useTranslations } from "next-intl";

/** Message for an admin action's result code (admin.errors.*), falling back to a generic one. */
export function useActionError() {
  const t = useTranslations("admin.errors");
  return (code: string) => (t.has(code) ? t(code) : t("unexpected"));
}
