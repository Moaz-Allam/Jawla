"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

// The listing's own parameters survive a language switch (spec 0005 AC-19); nothing else in the
// address does, so a token or a signed parameter never travels to the other language's page.
const KEPT_PARAMS = new Set(["q", "min", "max", "cur", "dur", "sort", "page"]);

const noSubscription = () => () => {};

function keptQuery(search: string): Record<string, string | string[]> {
  const query: Record<string, string | string[]> = {};
  for (const [key, value] of new URLSearchParams(search)) {
    if (!KEPT_PARAMS.has(key)) continue;
    const existing = query[key];
    if (existing === undefined) query[key] = value;
    else query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
  }
  return query;
}

/** Switches the current page between English and Arabic. The label is in the other language. */
export function LocaleSwitch({ className = "" }: { className?: string }) {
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
      href={{ pathname, query: keptQuery(search) }}
      locale={other}
      lang={other}
      className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${className}`}
    >
      {t("switchLanguage")}
    </Link>
  );
}
