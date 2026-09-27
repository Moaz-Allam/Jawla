import { defineRouting } from "next-intl/routing";

// English at unprefixed paths (/trips/...), Arabic under /ar (/ar/trips/...).
export const routing = defineRouting({
  locales: ["en", "ar"],
  defaultLocale: "en",
  localePrefix: "as-needed",
});

export type AppLocale = (typeof routing.locales)[number];

export const localeDirection: Record<AppLocale, "ltr" | "rtl"> = { en: "ltr", ar: "rtl" };
