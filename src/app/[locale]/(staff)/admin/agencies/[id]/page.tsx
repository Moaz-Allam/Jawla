import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { setAgencyDisabled } from "@/lib/admin/actions";
import { formatCairo } from "@/lib/admin/audit-format";
import { agencyIdSchema } from "@/lib/admin/schemas";
import { getAgency, listAgencyMedia } from "@/lib/admin/queries";
import { foundedYearMax } from "@/lib/agencies/schemas";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { AccessToggleForm } from "../../access-toggle-form";
import { MediaManager } from "../../media-manager";
import { AgencyLogoField } from "./logo-field";
import { AgencyProfileForm } from "./profile-form";
import { RenameAgencyForm } from "./rename-form";
import { AgencyTaglineForm } from "./tagline-form";

type Props = { params: Promise<{ id: string }> };

export default async function AgencyPage({ params }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = agencyIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const supabase = await createClient();
  const agency = await getAgency(supabase, id.data);
  if (!agency) notFound();
  const media = await listAgencyMedia(supabase, agency.id);
  const t = await getTranslations({ locale: "en", namespace: "admin" });

  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";
  const cardTitle = "mb-4 text-h2 font-bold text-ink md:text-h2-lg";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/agencies"
          className="text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span aria-hidden="true" className="inline-block rtl:rotate-180">
            ←
          </span>{" "}
          {t("agency.back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{agency.name}</h1>
          {agency.disabledAt ? (
            <StatusBadge tone="danger">{t("status.disabled")}</StatusBadge>
          ) : (
            <StatusBadge tone="success">{t("status.active")}</StatusBadge>
          )}
        </div>
        <p className="mt-1 text-small text-ink-muted" dir="ltr">
          {t("agency.slug", { slug: agency.slug })}
        </p>
        {/* Spec 0006 AC-6: a disabled agency has no public page, so the link shows while active. */}
        {!agency.disabledAt && (
          <a
            href={`/agencies/${agency.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses("secondary", "mt-3")}
          >
            {t("agency.viewPublic")}
          </a>
        )}
      </div>

      <section aria-labelledby="agency-name" className={card}>
        <h2 id="agency-name" className={cardTitle}>
          {t("agency.renameTitle")}
        </h2>
        <RenameAgencyForm id={agency.id} name={agency.name} nameAr={agency.nameAr} />
      </section>

      <section aria-labelledby="agency-tagline" className={card}>
        <h2 id="agency-tagline" className={cardTitle}>
          {t("agency.taglineTitle")}
        </h2>
        <AgencyTaglineForm id={agency.id} tagline={agency.tagline} />
      </section>

      <section aria-labelledby="agency-profile" className={card}>
        <h2 id="agency-profile" className={cardTitle}>
          {t("agency.profileTitle")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("agency.profileIntro")}</p>
        <AgencyProfileForm
          id={agency.id}
          about={agency.about}
          officeArea={agency.officeArea}
          foundedYear={agency.foundedYear}
          maxYear={foundedYearMax()}
        />
      </section>

      <section aria-labelledby="agency-logo" className={card}>
        <h2 id="agency-logo" className={cardTitle}>
          {t("agency.logoTitle")}
        </h2>
        <AgencyLogoField agencyId={agency.id} logoPath={agency.logoPath} />
      </section>

      {/* AC-8: also while the agency is disabled. */}
      <MediaManager
        owner={{ kind: "agency", id: agency.id }}
        title={agency.name}
        media={media}
        coverId={null}
      />

      <section aria-labelledby="agency-login" className={card}>
        <h2 id="agency-login" className={cardTitle}>
          {t("agency.loginTitle")}
        </h2>
        {agency.login ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex flex-wrap items-center gap-3 text-body">
              <span className="font-semibold">{agency.login.displayName}</span>
              {agency.login.disabledAt ? (
                <StatusBadge tone="danger">{t("status.disabled")}</StatusBadge>
              ) : (
                <StatusBadge tone="success">{t("status.active")}</StatusBadge>
              )}
            </p>
            <Link href="/admin/staff" className={buttonClasses("secondary")}>
              {t("agency.manageLogin")}
            </Link>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-body text-ink-muted">{t("agency.noLogin")}</p>
            {!agency.disabledAt && (
              <Link
                href={{ pathname: "/admin/staff", query: { agency: agency.id } }}
                className={buttonClasses("primary")}
              >
                {t("agency.createLogin")}
              </Link>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="agency-access" className={card}>
        <h2 id="agency-access" className={cardTitle}>
          {t("agency.accessTitle")}
        </h2>
        <p className="mb-4 text-body text-ink">
          {agency.disabledAt
            ? t("agency.disabledBody", {
                date: formatCairo(agency.disabledAt),
                reason: agency.disabledReason ?? "",
              })
            : t("agency.activeBody")}
        </p>
        <AccessToggleForm
          action={setAgencyDisabled}
          hidden={{ id: agency.id }}
          isDisabled={agency.disabledAt !== null}
          idPrefix={`agency-${agency.id}`}
          labels={{
            disable: t("agency.disable"),
            enable: t("agency.enable"),
            reason: t("agency.reason"),
            reasonHint: t("agency.reasonHint"),
            confirm: t("agency.confirmDisable"),
            disabledDone: t("agency.disabled"),
            enabledDone: t("agency.enabled"),
          }}
        />
      </section>
    </div>
  );
}
