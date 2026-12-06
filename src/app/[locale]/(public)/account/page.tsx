import type { Metadata } from "next";
import { notFound, redirect as redirectTo } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { EmailLanguageForm } from "@/components/tourists/email-language-form";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { brand } from "@/config/brand";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { displayContext } from "@/lib/fx/display";
import { localePath } from "@/lib/site";
import { loadAccountLocale } from "@/lib/tourists/account";
import { deleteMyAccount, signOutEverywhere } from "@/lib/tourists/account-actions";
import { signInPath } from "@/lib/tourists/paths";
import { getTouristSession } from "@/lib/tourists/queries";
import { localeTag } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// Settings (spec 0016 AC-5 to AC-9): the account email (read only), the email language, the display
// currency (kept on the account), sign out everywhere, and delete account. Signed out, or a tourist
// the database no longer counts: to `/sign-in`, which comes back here. Any other session goes to
// /staff. Every action runs with the tourist's own session. Never indexed.

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "touristAccount.settings" });
  return {
    title: t("metaTitle", { brand: brand.name[locale] }),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

function Section({
  heading,
  intro,
  children,
}: {
  heading: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-card bg-muted p-5 md:p-8">
      <div className="flex flex-col gap-1">
        <h2 className="text-body font-bold text-ink">{heading}</h2>
        {intro && <p className="text-small text-ink-muted">{intro}</p>}
      </div>
      {children}
    </section>
  );
}

export default async function AccountPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);

  const session = await getTouristSession();
  if (session.status === "other") redirect({ href: "/staff", locale });
  if (session.status !== "tourist" || !session.email) {
    redirectTo(signInPath(locale, localePath(locale, "/account")));
  }

  const t = await getTranslations({ locale, namespace: "touristAccount.settings" });
  const [savedLocale, { chosen }] = await Promise.all([loadAccountLocale(), displayContext()]);
  const currencyName =
    new Intl.DisplayNames(localeTag(locale), { type: "currency" }).of(chosen) ?? chosen;

  return (
    <>
      <PublicHeader locale={locale} />
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-8 pb-16 lg:px-8">
        <h1 className="font-display text-section font-semibold tracking-display text-ink md:text-section-md">
          {t("title")}
        </h1>

        <Section heading={t("emailHeading")} intro={t("emailNote")}>
          <p
            data-ph-mask
            dir="ltr"
            className="text-body font-semibold break-all text-ink rtl:text-end"
          >
            {session.email}
          </p>
        </Section>

        <Section heading={t("languageHeading")} intro={t("languageIntro")}>
          <EmailLanguageForm
            locale={locale}
            current={savedLocale ?? locale}
            labels={{
              legend: t("languageHeading"),
              en: t("english"),
              ar: t("arabic"),
              save: t("save"),
              saved: t("saved"),
              invalid: t("errors.invalid"),
              unavailable: t("errors.unavailable"),
            }}
          />
        </Section>

        <Section heading={t("currencyHeading")} intro={t("currencyIntro")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex flex-col">
              <span className="text-body font-semibold text-ink">{currencyName}</span>
              <span className="text-small text-ink-muted" dir="ltr">
                {chosen}
              </span>
            </p>
            <CurrencyPicker locale={locale} place="settings" />
          </div>
        </Section>

        <Section heading={t("signOutHeading")} intro={t("signOutIntro")}>
          <ConfirmDialog
            triggerLabel={t("signOutButton")}
            title={t("signOutConfirmTitle")}
            confirmLabel={t("signOutButton")}
            cancelLabel={t("cancel")}
            action={signOutEverywhere}
            fields={{ locale }}
            errorText={t("errors.unavailable")}
          >
            <p>{t("signOutConfirmBody")}</p>
          </ConfirmDialog>
        </Section>

        <Section heading={t("deleteHeading")} intro={t("deleteIntro")}>
          <ConfirmDialog
            destructive
            triggerLabel={t("deleteButton")}
            title={t("deleteConfirmTitle")}
            confirmLabel={t("deleteConfirm")}
            cancelLabel={t("cancel")}
            action={deleteMyAccount}
            fields={{ locale }}
            errorText={t("errors.unavailable")}
          >
            <ul className="flex list-disc flex-col gap-2 ps-5">
              <li>{t("deletePoints.gone")}</li>
              <li>{t("deletePoints.bookings")}</li>
              <li>{t("deletePoints.again")}</li>
            </ul>
          </ConfirmDialog>
        </Section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
