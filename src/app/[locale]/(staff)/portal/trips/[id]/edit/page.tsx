import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DeleteTripPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/delete-trip-panel";
import { DeparturesPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/departures-panel";
import { StatusPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/status-panel";
import { TripForm } from "@/components/trip-form/trip-form";
import { buttonClasses } from "@/components/ui/button";
import { ChevronStartIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requirePortalPage } from "@/lib/portal/session";
import { adminTripDepartures } from "@/lib/departures/queries";
import { cairoToday, formatDepartureDateTime, salesCloseBefore } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { getTripForEditor } from "@/lib/trips/queries";
import { tripIdSchema } from "@/lib/trips/schemas";
import { comingTimes, standardDates, tripFormProps } from "@/lib/trips/standard/form-props";

// The trip helper waits up to 50 seconds for the AI, in a server action of this page (spec 0038).
export const maxDuration = 60;

type Props = { params: Promise<{ locale: AppLocale; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("trips.edit")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0031: the agency answers the standard form; the page is written from its answers (row level
// security reads only its own trips, so another agency's id is not found). Dates and seats come once
// the trip has a page; only admins feature a trip.
export default async function PortalTripEditor({ params }: Props) {
  const { locale, id: rawId } = await params;
  setRequestLocale(locale);
  const staff = await requirePortalPage(locale);
  const id = tripIdSchema.safeParse(rawId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [trip, editor, departures] = await Promise.all([
    getTripForEditor(supabase, id.data),
    tripFormProps(supabase, id.data, "agency", locale),
    adminTripDepartures(supabase, id.data),
  ]);
  if (!trip || !editor || trip.agency.id !== staff.agency?.id) notFound();

  const live = editor.form.live;
  const now = new Date();
  const closeBefore = salesCloseBefore(now, platform.bookingCutoffHours).toISOString();
  const datesPanel = (
    <DeparturesPanel
      tripId={trip.id}
      departures={departures}
      today={cairoToday(now)}
      salesCloseBefore={closeBefore}
      cutoffHours={platform.bookingCutoffHours}
      unlimited={trip.unlimited_seats}
      tripPrices={{
        adultPiasters: trip.price_per_person_piasters,
        childPiasters: trip.child_max_age === null ? null : trip.child_price_per_person_piasters,
      }}
      departureBase={null}
      standard={standardDates(live)}
    />
  );
  const t = await getTranslations({ locale, namespace: "portal" });
  const tTrips = await getTranslations({ locale, namespace: "admin.trips" });
  const basePath = `/portal/trips/${trip.id}`;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <Link
          href={basePath}
          className="inline-flex min-h-11 items-center gap-1 self-start rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronStartIcon className="size-4" />
          {t("editor.backToTrip")}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h1 dir="auto" className="text-h1 font-bold text-primary md:text-h1-lg">
              {(locale === "ar" && trip.title_ar) || trip.title}
            </h1>
            <StatusBadge
              tone={
                trip.status === "published"
                  ? "success"
                  : trip.status === "draft"
                    ? "neutral"
                    : "warning"
              }
            >
              {t(`trips.status.${trip.status}`)}
            </StatusBadge>
          </div>
          {trip.status === "published" && (
            <Link
              href={`/trips/${trip.slug}`}
              target="_blank"
              className={buttonClasses("secondary")}
            >
              {tTrips("editor.viewPublic")}
            </Link>
          )}
        </div>
        <p className="max-w-prose text-body text-ink-muted">{t("editor.liveNote")}</p>
        {trip.agency_disabled_at && <Notice tone="error">{tTrips("editor.agencyDisabled")}</Notice>}
      </header>

      <TripForm
        {...editor.props}
        dateTimes={comingTimes(departures)}
        datesPanel={trip.standard && live ? datesPanel : undefined}
      />

      {/* Spec 0034: a standard trip's dates box sits in the form's Pricing step. */}
      {!trip.standard && datesPanel}
      {trip.status === "published" && (
        <StatusPanel
          tripId={trip.id}
          status={trip.status}
          missing={[]}
          firstPublished={
            trip.first_published_at && formatDepartureDateTime(trip.first_published_at, locale)
          }
          hiddenByAdmin={trip.hidden_by_admin}
          viewer="agency"
          inForm
          old={!trip.standard}
        />
      )}
      <DeleteTripPanel tripId={trip.id} wasPublished={trip.first_published_at !== null} />
    </div>
  );
}
