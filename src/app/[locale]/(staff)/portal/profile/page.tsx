import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgencyLogo } from "@/components/agencies/agency-logo";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { AgencyLogoField } from "@/app/[locale]/(staff)/admin/agencies/[id]/logo-field";
import { AgencyProfileForm } from "@/app/[locale]/(staff)/admin/agencies/[id]/profile-form";
import { RenameAgencyForm } from "@/app/[locale]/(staff)/admin/agencies/[id]/rename-form";
import { AgencyTaglineForm } from "@/app/[locale]/(staff)/admin/agencies/[id]/tagline-form";
import { foundedYearMax } from "@/lib/agencies/schemas";
import { MediaManager } from "@/app/[locale]/(staff)/admin/media-manager";
import { listAgencyMedia } from "@/lib/admin/queries";
import { loadAgencyPlaces } from "@/lib/custom-trips/queries";
import { customTripsShown, requirePortalPage } from "@/lib/portal/session";
import { loadPortalProfile } from "@/lib/portal/queries";
import { createClient } from "@/lib/supabase/server";
import { PlacesForm } from "./places-form";
import { ProfileForm } from "./profile-form";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("profile.metaTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0007 AC-10: the agency's public profile and private contacts, read only (from
// api.agency_profile(), never our internal notes), then the signed in user's own details form.
// Spec 0014: the agency manages its own logo, photos, and videos here (the admin tools, with the
// agency's own session; row level security and the guards limit them to this agency). Owner
// 2026-12-11: it edits its own names, tagline, about, office area, and founding year too (audited;
// the Verified mark stays, verification stays with admins).
export default async function PortalProfile({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const staff = await requirePortalPage(locale);
  const t = await getTranslations({ locale, namespace: "portal" });
  const profile = await loadPortalProfile();
  const agencyId = staff.agency?.id ?? null;
  const supabase = await createClient();
  const media = agencyId ? await listAgencyMedia(supabase, agencyId) : [];
  const about = agencyId
    ? ((await supabase.from("agencies").select("about").eq("id", agencyId).maybeSingle()).data
        ?.about ?? null)
    : null;
  const places = (await customTripsShown()) ? await loadAgencyPlaces(locale) : [];
  const brandName = brand.name[locale];
  const shownName = (locale === "ar" ? profile?.nameAr : null) ?? profile?.name ?? "";

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("profile.heading")}</h1>

      {profile && (
        <div className="grid gap-6 md:grid-cols-2">
          <section
            aria-labelledby="portal-public"
            className="rounded-card bg-surface p-6 shadow-card"
          >
            <div className="flex items-center gap-4">
              <AgencyLogo name={shownName} logoPath={profile.logoPath} size="md" />
              <div className="min-w-0">
                <h2 id="portal-public" className="text-h2 font-bold text-ink">
                  {t("profile.publicTitle")}
                </h2>
                <p className="text-small text-ink-muted">{t("profile.publicIntro")}</p>
              </div>
            </div>
            <dl className="mt-4 flex flex-col gap-3">
              <Item label={t("profile.name")} value={profile.name} notSet={t("profile.notSet")} />
              <Item
                label={t("profile.nameAr")}
                value={profile.nameAr}
                notSet={t("profile.notSet")}
              />
              <Item
                label={t("profile.tagline")}
                value={profile.tagline}
                notSet={t("profile.notSet")}
              />
              <Item
                label={t("profile.officeArea")}
                value={profile.officeArea}
                notSet={t("profile.notSet")}
              />
              <Item
                label={t("profile.founded")}
                value={profile.foundedYear === null ? null : String(profile.foundedYear)}
                notSet={t("profile.notSet")}
              />
            </dl>
          </section>

          <section
            aria-labelledby="portal-contacts"
            className="rounded-card bg-surface p-6 shadow-card"
          >
            <h2 id="portal-contacts" className="text-h2 font-bold text-ink">
              {t("profile.contactsTitle")}
            </h2>
            <p className="text-small text-ink-muted">
              {t("profile.contactsIntro", { brand: brandName })}
            </p>
            <dl className="mt-4 flex flex-col gap-3">
              <Item
                label={t("profile.phone")}
                value={profile.phone}
                notSet={t("profile.notSet")}
                ltr
              />
              <Item
                label={t("profile.whatsapp")}
                value={profile.whatsapp}
                notSet={t("profile.notSet")}
                ltr
              />
              <Item
                label={t("profile.email")}
                value={profile.email}
                notSet={t("profile.notSet")}
                ltr
              />
              <Item
                label={t("profile.contactPerson")}
                value={profile.contactPerson}
                notSet={t("profile.notSet")}
              />
            </dl>
            <p className="mt-4 text-small text-ink">
              {t("profile.changeNote", { brand: brandName })}
            </p>
          </section>
        </div>
      )}

      {places.length > 0 && (
        <section
          id="places"
          aria-labelledby="portal-places"
          className="rounded-card bg-surface p-6 shadow-card"
        >
          <h2 id="portal-places" className="text-h2 font-bold text-ink">
            {t("profile.places.title")}
          </h2>
          <p className="mt-1 mb-4 text-small text-ink-muted">{t("profile.places.intro")}</p>
          <PlacesForm places={places} />
        </section>
      )}

      {profile && agencyId && (
        <>
          <section
            aria-labelledby="portal-edit"
            className="flex flex-col gap-6 rounded-card bg-surface p-6 shadow-card"
          >
            <div>
              <h2 id="portal-edit" className="text-h2 font-bold text-ink">
                {t("profile.editTitle")}
              </h2>
              <p className="text-small text-ink-muted">{t("profile.editIntro")}</p>
            </div>
            <RenameAgencyForm id={agencyId} name={profile.name} nameAr={profile.nameAr} />
            <AgencyTaglineForm id={agencyId} tagline={profile.tagline} />
            <AgencyProfileForm
              id={agencyId}
              about={about}
              officeArea={profile.officeArea}
              foundedYear={profile.foundedYear}
              maxYear={foundedYearMax()}
            />
          </section>
          <section
            aria-labelledby="portal-logo"
            className="rounded-card bg-surface p-6 shadow-card"
          >
            <h2 id="portal-logo" className="mb-4 text-h2 font-bold text-ink">
              {t("profile.logoTitle")}
            </h2>
            <AgencyLogoField agencyId={agencyId} logoPath={profile.logoPath} />
          </section>
          <p className="rounded-card bg-surface p-4 text-small text-ink shadow-card">
            {t("profile.mediaRule", { brand: brandName })}
          </p>
          <MediaManager
            owner={{ kind: "agency", id: agencyId }}
            title={profile.name}
            media={media}
            coverId={null}
          />
        </>
      )}

      <section
        aria-labelledby="portal-account"
        className="max-w-xl rounded-card bg-surface p-6 shadow-card"
      >
        <h2 id="portal-account" className="text-h2 font-bold text-ink">
          {t("account.profileTitle")}
        </h2>
        <p className="mt-1 mb-4 text-small text-ink-muted">
          {t("account.profileIntro", { brand: brandName })}
        </p>
        <p className="mb-4 text-small text-ink">
          <span className="block font-semibold">{t("account.email")}</span>
          <span dir="ltr" data-ph-mask className="ph-no-capture">
            {staff.email}
          </span>
        </p>
        <ProfileForm displayName={staff.displayName} phone={staff.phone} />
      </section>
    </div>
  );
}

function Item({
  label,
  value,
  notSet,
  ltr = false,
}: {
  label: string;
  value: string | null;
  notSet: string;
  ltr?: boolean;
}): ReactNode {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-small font-semibold text-ink-muted">{label}</dt>
      <dd className="text-body break-words text-ink">
        {value ? (
          <span dir={ltr ? "ltr" : "auto"} className="ph-no-capture" data-ph-mask>
            {value}
          </span>
        ) : (
          <span className="text-ink-muted">{notSet}</span>
        )}
      </dd>
    </div>
  );
}
