import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getTouristSession } from "@/lib/tourists/queries";

type Props = { params: Promise<{ locale: string }> };

// Spec 0021 (owner 2026-12-11, after the spec 0020 security review): the sign in email no longer
// carries a link, because a link someone sends you could sign you in to their account (login CSRF).
// This address stays for links sent before the change (they lasted 10 minutes): it reads nothing,
// signs no one in, and points to the code. Never indexed, no referrer (an old link's token is in the
// address); a staff or other non tourist session goes to /staff.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "myBookings.link" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function OldSignInLinkPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  const t = await getTranslations({ locale, namespace: "myBookings.link" });

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        <section className="flex flex-col gap-4 rounded-card bg-muted p-5 md:p-8">
          <Notice tone="info">{t("retired")}</Notice>
          <Link
            href="/sign-in"
            className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("signIn")}
          </Link>
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
