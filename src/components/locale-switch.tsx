"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { languageSwitchQuery } from "@/lib/discovery/params";

// The listing's own parameters survive a language switch (spec 0005 AC-19); nothing else in the
// address does, so a token or a signed parameter never travels to the other language's page.
const noSubscription = () => () => {};

/** Switches the current page between English and Arabic. The label is in the other language. */
/** `className` carries the colour (default `text-primary`); customer pages pass their own (spec 0013). */
export function LocaleSwitch({
  className = "text-primary focus-visible:outline-primary",
}: {
  className?: string;
}) {
  const locale = useLocale();
  const pathname = usePathname();
  const t = useTranslations("home");
  const other: AppLocale = locale === "ar" ? "en" : "ar";
  // Read at render time; the server renders without the query and the client fills it in.
  const search = useSyncExternalStore(
    noSubscription,
    () => window.location.search,
    () => "",
  );

  return (
    <Link
      href={{ pathname, query: languageSwitchQuery(search, pathname) }}
      locale={other}
      lang={other}
      className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 ${className}`}
    >
      {t("switchLanguage")}
    </Link>
  );
}
