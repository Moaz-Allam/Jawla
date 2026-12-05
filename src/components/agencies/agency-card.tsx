import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { ChevronEndIcon, PinIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import type { AgencySummary } from "@/lib/agencies/listing";
import { agencyDisplayName } from "@/lib/discovery/home";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";
import { AgencyLogo } from "./agency-logo";
import { VerifiedBadge } from "./verified-badge";

// One agency in the list (spec 0006 AC-2): a photo (owner 2026-12-05: the cover of its newest trip,
// else the logo on a tint), logo or initials, name, title, office area, and the number of visible
// trips, then the plain Verified Provider mark (slice 08b). The whole card is one link (the name's link stretches over it), so nothing
// inside is interactive. Facts only: no rating, ranking, "best", booked count, or compare control.

export async function AgencyCard({
  agency,
  locale,
  headingLevel = "h2",
}: {
  agency: AgencySummary;
  locale: AppLocale;
  headingLevel?: "h2" | "h3";
}) {
  const t = await getTranslations({ locale, namespace: "discovery.agencies" });
  const Heading = headingLevel;
  const name = agencyDisplayName(agency, locale);
  const nameLang = locale === "ar" && agency.nameAr ? "ar" : "en";

  return (
    <article className="group relative flex h-full flex-col gap-4 rounded-card bg-muted p-2.5 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary">
      <div className="relative aspect-[16/10] overflow-hidden rounded-card bg-sky">
        {agency.coverPath ? (
          <Image
            src={mediaUrl(agency.coverPath)}
            alt=""
            fill
            sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 95vw"
            className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
          />
        ) : (
          <div className="grid size-full place-items-center">
            <AgencyLogo name={name} logoPath={agency.logoPath} size="lg" />
          </div>
        )}
      </div>
      <div className="flex items-start gap-4 px-2.5 pb-2.5">
        <AgencyLogo name={name} logoPath={agency.logoPath} size="md" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Heading className="text-body font-semibold text-ink">
            <Link
              href={`/agencies/${agency.slug}`}
              lang={nameLang}
              dir="auto"
              className="rounded-control after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-hover:underline group-hover:underline-offset-4"
            >
              {name}
            </Link>
          </Heading>
          {agency.tagline && (
            <p lang="en" dir="auto" className="text-small text-ink-muted">
              {agency.tagline}
            </p>
          )}
          {agency.officeArea && (
            <p className="flex items-center gap-1.5 text-small text-ink-muted">
              <PinIcon className="size-4 shrink-0" />
              <span lang="en" dir="auto">
                {agency.officeArea}
              </span>
            </p>
          )}
          <p className="text-small font-semibold text-ink">
            {t("tripCount", {
              count: agency.tripCount,
              number: formatNumber(agency.tripCount, locale),
            })}
          </p>
          {agency.verifiedAt && <VerifiedBadge locale={locale} />}
        </div>
        <ChevronEndIcon className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
      </div>
    </article>
  );
}
