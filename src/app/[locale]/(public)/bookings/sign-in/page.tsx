import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { SignInLink } from "@/components/tourists/sign-in-link";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { signInLinkToken } from "@/lib/tourists/sign-in";
import { getTouristSession } from "@/lib/tourists/queries";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string | string[] }>;
};

// The sign in email's link (spec 0012 AC-6, AC-10): one "Sign in" button, so only a person pressing
// it spends the token (Referrer-Policy no-referrer from next.config.ts; the `token` parameter is
// scrubbed from analytics and error URLs). A malformed token shows the failure at once; a staff or
// other non tourist session goes to /staff. Never indexed.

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

export default async function TouristSignInLinkPage({ params, searchParams }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  const t = await getTranslations({ locale, namespace: "myBookings.link" });
  const raw = (await searchParams).token;
  const token = signInLinkToken(typeof raw === "string" ? raw : null);

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>
        <section className="rounded-card bg-muted p-5 md:p-8">
          <SignInLink token={token} />
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
