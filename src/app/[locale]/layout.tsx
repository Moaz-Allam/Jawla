import type { Metadata } from "next";
import { Cairo, Inter } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { VercelInsights } from "@/components/analytics/vercel-insights";
import { brand } from "@/config/brand";
import { localeDirection, routing } from "@/i18n/routing";
import { hostingName, siteUrl } from "@/lib/site";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const cairo = Cairo({ subsets: ["arabic"], variable: "--font-cairo", display: "swap" });

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "home" });
  // metadataBase makes page metadata URLs (canonical, alternates, Open Graph images) absolute.
  return { metadataBase: siteUrl(), title: brand.name[locale], description: t("tagline") };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  return (
    <html
      lang={locale}
      dir={localeDirection[locale]}
      className={`${inter.variable} ${cairo.variable}`}
      // Browser extensions (seen: a shopping extension adding `data-*-fonts-loaded`) write attributes
      // on <html> before React loads. This silences only this element's own attributes, one level.
      suppressHydrationWarning
    >
      <body className="min-h-dvh font-sans text-body antialiased">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
        {/* Vercel's analytics scripts are served only by Vercel (owner 2026-12-21: Hostinger main). */}
        {hostingName() === "vercel" ? <VercelInsights /> : null}
      </body>
    </html>
  );
}
