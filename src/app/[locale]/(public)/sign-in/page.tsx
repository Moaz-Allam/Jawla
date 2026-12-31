import type { Metadata } from "next";
import { notFound, redirect as redirectTo } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { TouristSignOut } from "@/components/tourists/my-bookings-parts";
import { TouristSignIn } from "@/components/tourists/tourist-sign-in";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/config/brand";
import { Link, redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { googleSignInEnabled } from "@/lib/auth/google";
import { turnstileSiteKey } from "@/lib/bookings/turnstile";
import { afterSignInPath } from "@/lib/tourists/paths";
import { getTouristSession } from "@/lib/tourists/queries";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Sign in or create an account (spec 0016 AC-3): since spec 0036 the email and password form comes
// first, with "Forgot password? Continue with code" and "Don't have an account? Sign up" opening the
// spec 0012 code steps. A code creates the account on first use, so both reach the same flow. Signed in, the tourist goes
// to `next` (a safe same-site path) or My bookings; a tourist already signed in goes there at once,
// and any other session (staff, or a user without the mark) goes to /staff. The notices come from
// Settings (AC-8, AC-9; the password ones, spec 0029). Never indexed; `next` is stripped from analytics addresses.

const NOTICES = [
  "signed_out_everywhere",
  "account_deleted",
  "password_saved",
  "password_removed",
] as const;
/** Spec 0037: a Google sign in that did not finish comes back with this. */
const ERROR_NOTICES = ["google_failed"] as const;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "signIn" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function SignInPage({ params, searchParams }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const query = await searchParams;
  const next = afterSignInPath(locale, first(query.next));
  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  if (session.status === "tourist" && session.email) redirectTo(next);

  const t = await getTranslations({ locale, namespace: "signIn" });
  const menu = await getTranslations({ locale, namespace: "touristAccount.menu" });
  const notice = NOTICES.find((value) => value === first(query.notice));
  const errorNotice = ERROR_NOTICES.find((value) => value === first(query.notice));

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
            {t("title")}
          </h1>
          <p className="text-body text-ink-muted">{t("intro")}</p>
        </div>
        {notice && <Notice tone="success">{t(`notices.${notice}`)}</Notice>}
        {errorNotice && <Notice tone="error">{t(`notices.${errorNotice}`)}</Notice>}
        <section className="flex flex-col gap-5 rounded-card bg-muted p-5 md:p-8">
          <TouristSignIn
            locale={locale}
            siteKey={turnstileSiteKey()}
            next={next}
            google={googleSignInEnabled()}
          />
          <p className="text-small text-ink-muted">
            {t.rich("privacy", {
              link: (chunks) => (
                <Link
                  href="/privacy"
                  className="font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {chunks}
                </Link>
              ),
            })}
          </p>
          {/* A tourist session the database no longer counts (blocked, or never confirmed) can
              still end itself. */}
          {session.status === "tourist" && (
            <TouristSignOut locale={locale} label={menu("signOut")} />
          )}
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
