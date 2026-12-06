import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { isTouristClaims } from "@/lib/auth/claims";
import { createClient } from "@/lib/supabase/server";
import { AccountMenu, HeaderSignIn } from "./account-menu";

// Spec 0016 AC-1: the header's account control, decided from the session's signed claims only (no
// database read on every page). A tourist gets the profile menu; any other session (staff, or a user
// without the tourist mark) gets "Staff area", which `/staff` routes; nobody signed in gets "Sign in".

const PILL =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-pill bg-primary text-small font-semibold text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:px-5";

export async function AccountControl({ locale }: { locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "touristAccount.menu" });
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;

  if (claims?.sub && isTouristClaims(claims)) {
    return (
      <AccountMenu
        email={typeof claims.email === "string" ? claims.email : ""}
        locale={locale}
        buttonClassName="ms-1 inline-flex size-11 items-center justify-center rounded-full bg-primary text-surface transition-colors hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        labels={{
          open: t("open"),
          menu: t("label"),
          myBookings: t("myBookings"),
          match: t("match"),
          matchHint: t("matchHint"),
          soon: t("soon"),
          settings: t("settings"),
          signOut: t("signOut"),
        }}
      />
    );
  }
  if (claims?.sub) {
    return (
      <Link href="/staff" className={`ms-1 px-4 ${PILL}`}>
        {t("staffArea")}
      </Link>
    );
  }
  return <HeaderSignIn label={t("signIn")} className={`ms-1 ${PILL}`} />;
}
