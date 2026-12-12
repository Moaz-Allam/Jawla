"use client";

import * as Sentry from "@sentry/nextjs";
import posthog from "posthog-js";
import { useEffect } from "react";
import { Logo } from "@/components/brand/logo";
import { brand } from "@/config/brand";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import "./globals.css";

// Last-resort error page: replaces the root layout, so it can't use next-intl's provider. It reads
// the same message files directly and picks the locale from the URL.
export default function GlobalError({
  error,
  retry,
}: Readonly<{
  error: Error & { digest?: string };
  retry: () => void;
}>) {
  useEffect(() => {
    Sentry.captureException(error);
    if (posthog.__loaded) posthog.captureException(error);
  }, [error]);

  const isArabic = typeof window !== "undefined" && /^\/ar(\/|$)/.test(window.location.pathname);
  const t = (isArabic ? ar : en).errors;

  const tryAgain = () => {
    if (posthog.__loaded) posthog.capture("error_recovery_attempted");
    retry();
  };

  return (
    <html lang={isArabic ? "ar" : "en"} dir={isArabic ? "rtl" : "ltr"}>
      <body className="min-h-dvh font-sans text-body antialiased">
        <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-6 px-4 py-12">
          <Logo
            label={brand.name[isArabic ? "ar" : "en"]}
            className="h-8 self-start text-primary"
          />
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t.somethingWentWrong}</h1>
          <p className="text-body text-ink-muted">{t.somethingWentWrongBody}</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={tryAgain}
              className="inline-flex min-h-11 items-center rounded-control bg-primary px-5 text-body font-semibold text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t.tryAgain}
            </button>
            {/* A full page load: this page replaces the root layout, so there is no router to use. */}
            <a
              href={isArabic ? "/ar" : "/"}
              className="inline-flex min-h-11 items-center rounded-control border border-primary px-5 text-body font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t.backHome}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
