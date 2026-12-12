"use client";

import * as Sentry from "@sentry/nextjs";
import { useLocale, useTranslations } from "next-intl";
import posthog from "posthog-js";
import { useEffect } from "react";
import { Logo } from "@/components/brand/logo";
import { PublicSurface } from "@/components/public/public-surface";
import { Button, buttonClasses } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";

// A page that fails while rendering shows this inside the site, in the visitor's language, instead of
// the last resort global error page, on the public surface like not-found (spec 0013). It says what happened, never why: the error itself goes only to
// Sentry and PostHog.
export default function LocaleError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("errors");
  const locale = useLocale() as AppLocale;

  useEffect(() => {
    Sentry.captureException(error);
    if (posthog.__loaded) posthog.captureException(error);
  }, [error]);

  const tryAgain = () => {
    if (posthog.__loaded) posthog.capture("error_recovery_attempted");
    retry();
  };

  return (
    <PublicSurface>
      <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-5 px-4 py-12">
        <Link
          href="/"
          className="mb-4 self-start rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Logo label={brand.name[locale]} className="h-8" />
        </Link>
        <h1 className="font-display text-section font-semibold tracking-display text-balance text-ink md:text-section-md">
          {t("somethingWentWrong")}
        </h1>
        <p className="text-lead text-ink-muted">{t("somethingWentWrongBody")}</p>
        <div className="flex flex-wrap gap-3">
          <Button onClick={tryAgain}>{t("tryAgain")}</Button>
          <Link href="/" className={buttonClasses("secondary")}>
            {t("backHome")}
          </Link>
        </div>
      </main>
    </PublicSurface>
  );
}
