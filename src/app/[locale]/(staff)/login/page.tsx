import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StaffFrame } from "@/components/staff/staff-frame";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { guardStaffPage } from "@/lib/auth/session";
import { STAFF_SIGN_IN_ACTION, turnstileSiteKey } from "@/lib/bookings/turnstile";
import { LoginForm } from "./login-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "login" });
  return { title: `${t("metaTitle")} · ${brand.name[locale]}` };
}

export default async function LoginPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await guardStaffPage("login", locale);
  const t = await getTranslations({ locale, namespace: "login" });
  const brandName = brand.name[locale];

  return (
    <StaffFrame locale={locale}>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:items-center md:gap-12 md:py-16">
        <section className="order-2 md:order-1" aria-labelledby="login-aside-title">
          <h2 id="login-aside-title" className="text-h2 font-bold text-primary md:text-h2-lg">
            {t("asideTitle")}
          </h2>
          <ul className="mt-6 flex flex-col gap-4">
            {(["trips", "seats", "bookings"] as const).map((key) => (
              <li key={key} className="flex gap-3 text-body text-ink">
                <span
                  aria-hidden="true"
                  className="mt-2 size-2 shrink-0 rounded-full bg-secondary"
                />
                {t(`asidePoints.${key}`)}
              </li>
            ))}
          </ul>
        </section>

        <section className="order-1 rounded-card bg-surface p-6 shadow-card md:order-2 md:p-8">
          <h1 className="text-h2 font-bold text-primary md:text-h2-lg">{t("title")}</h1>
          <p className="mt-2 text-body text-ink-muted">{t("intro", { brand: brandName })}</p>
          <LoginForm siteKey={turnstileSiteKey()} turnstileAction={STAFF_SIGN_IN_ACTION} />
          <p className="mt-6 border-t border-ink-muted/20 pt-4 text-small text-ink-muted">
            {t("help", { brand: brandName })}
          </p>
        </section>
      </div>
    </StaffFrame>
  );
}
