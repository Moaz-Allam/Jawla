import type { Metadata } from "next";
import { notFound, redirect as redirectTo } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CurrencyPicker } from "@/components/fx/currency-picker";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { DetailsForm } from "@/components/tourists/details-form";
import { EmailLanguageForm } from "@/components/tourists/email-language-form";
import { ExploreDestinationsLink } from "@/components/tourists/explore-destinations";
import { PasswordSection } from "@/components/tourists/password-section";
import { SavedCards } from "@/components/tourists/saved-cards";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { commonCountryOptions, countryOptions } from "@/lib/bookings/countries";
import { turnstileSiteKey } from "@/lib/bookings/turnstile";
import { displayContext } from "@/lib/fx/display";
import { localePath } from "@/lib/site";
import { loadAccountLocale, loadPasswordState } from "@/lib/tourists/account";
import { deleteMyAccount, signOutEverywhere } from "@/lib/tourists/account-actions";
import { logger } from "@/lib/observability/logger";
import { loadMyDetails } from "@/lib/tourists/details";
import { savedCardsEnabled } from "@/lib/payments";
import { loadSavedCards } from "@/lib/tourists/saved-cards";
import { signInPath } from "@/lib/tourists/paths";
import { getTouristSession, loadMyBookings } from "@/lib/tourists/queries";
import { localeTag } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// Settings (spec 0016 AC-5 to AC-9): the account email (read only), the password and saved cards
// (spec 0029), "Explore destinations" when no
// trip is confirmed and ahead (spec 0020 AC-6), the saved checkout details (spec 0019 AC-11), the
// password (spec 0029), the email language, the display currency (kept on the account), sign out everywhere,
// and delete account. Signed out, or a tourist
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
  const tc = await getTranslations({ locale, namespace: "checkout" });
  const cardsOn = savedCardsEnabled();
  const [savedLocale, password, cards, { chosen }, details, upcoming] = await Promise.all([
    loadAccountLocale(),
    loadPasswordState(),
    loadSavedCards().catch((error: unknown) => {
      logger.warn("saved_cards.unavailable", {
        error: error instanceof Error ? error.message : "unknown",
      });
      return null;
    }),
    displayContext(),
    // A failed read shows the form empty rather than failing Settings (and Delete account).
    loadMyDetails().catch((error: unknown) => {
      logger.warn("tourist.details_unavailable", {
        error: error instanceof Error ? error.message : "unknown",
      });
      return null;
    }),
    // Spec 0020 AC-6: whether any trip is confirmed and ahead; a failed read shows nothing.
    loadMyBookings()
      .then((rows) => rows.some((row) => row.label === "confirmed"))
      .catch((error: unknown) => {
        logger.warn("tourist.bookings_unavailable", {
          error: error instanceof Error ? error.message : "unknown",
        });
        return true;
      }),
  ]);
  const countries = countryOptions(locale);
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

        <Section
          heading={t("password.heading")}
          intro={t(password.hasPassword ? "password.introSet" : "password.introNone")}
        >
          <PasswordSection
            locale={locale}
            siteKey={turnstileSiteKey()}
            email={session.email}
            hasPassword={password.hasPassword}
            confirmed={password.confirmed}
          />
        </Section>

        {!upcoming && (
          <Section heading={t("tripsHeading")} intro={t("tripsNone")}>
            <ExploreDestinationsLink label={t("explore")} />
          </Section>
        )}

        <Section heading={t("detailsHeading")} intro={t("detailsIntro")}>
          {!details && <p className="text-small text-ink">{t("detailsNone")}</p>}
          <DetailsForm
            saved={details}
            countries={countries}
            commonCountries={commonCountryOptions(countries, platform.commonNationalities)}
            labels={{
              fullName: tc("form.fullName"),
              phone: tc("form.phone"),
              phoneHint: tc("form.phoneHint"),
              nationality: tc("form.nationality"),
              nationalityPlaceholder: tc("form.nationalityPlaceholder"),
              nationalityCommon: tc("form.nationalityCommon"),
              nationalityAll: tc("form.nationalityAll"),
              save: tc("form.save"),
              saved: t("detailsSaved"),
              errors: {
                invalid_name: tc("errors.invalid_name"),
                invalid_phone: tc("errors.invalid_phone"),
                invalid_nationality: tc("errors.invalid_nationality"),
                unavailable: t("errors.unavailable"),
              },
            }}
          />
        </Section>

        {cardsOn && (
          <Section heading={t("cards.heading")} intro={t("cards.intro")}>
            {cards ? (
              <SavedCards locale={locale} cards={cards} />
            ) : (
              <p className="text-small text-ink">{t("errors.unavailable")}</p>
            )}
          </Section>
        )}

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
            errorTexts={{ payment_open: t("errors.payment_open") }}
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
