import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";
import { customTripsOpen } from "@/lib/custom-trips/queries";
import { HeaderAccountControl } from "./header-account-control";

// Spec 0016 AC-1: the header's account control. A tourist gets the profile menu; any other session
// (staff, or a user without the tourist mark) gets "Staff area", which `/staff` routes; nobody signed
// in gets "Sign in". Since 2026-12-17 (owner: Vercel CPU) the choice is made in the browser from the
// session cookie (`headerAccount`), so customer pages read no cookie on the server and can be cached.
// This server part only supplies the words.

const PILL =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-pill bg-primary text-small font-semibold text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-5";

export async function AccountControl({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "touristAccount.menu" });
  const customTrips = await customTripsOpen();
  return (
    <HeaderAccountControl
      locale={locale}
      pillClassName={PILL}
      menuButtonClassName="ms-1 inline-flex size-11 items-center justify-center rounded-full bg-primary text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      labels={{
        signIn: t("signIn"),
        staffArea: t("staffArea"),
        menu: {
          open: t("open"),
          menu: t("label"),
          myBookings: t("myBookings"),
          customTrips: customTrips ? t("customTrips") : null,
          match: t("match"),
          matchHint: t("matchHint"),
          soon: t("soon"),
          settings: t("settings"),
          signOut: t("signOut"),
        },
      }}
    />
  );
}
