import { notFound } from "next/navigation";
import { Suspense } from "react";
import { KpiSkeleton } from "@/components/admin/kpi-card";
import { PerformancePanel } from "@/components/admin/performance-panel";
import { TripForm } from "@/components/trip-form/trip-form";
import { platform } from "@/config/platform";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Link, redirect } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { customTripBooking } from "@/lib/custom-trips/booked";
import { adminTripDepartures } from "@/lib/departures/queries";
import { cairoToday, salesCloseBefore } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { galleryOrder } from "@/lib/trips/content";
import { getTripForEditor, listDestinations } from "@/lib/trips/queries";
import { publishReadiness } from "@/lib/trips/readiness";
import { tripIdSchema } from "@/lib/trips/schemas";
import { comingTimes, standardDates, tripFormProps } from "@/lib/trips/standard/form-props";
import { TripStatusBadge } from "../trip-status-badge";
import { DeleteTripPanel } from "./delete-trip-panel";
import { DeparturesPanel } from "./departures-panel";
import { EditorDirtyProvider } from "./editor-dirty";
import { FeaturedToggle } from "./featured-toggle";
import { MediaManager } from "../../media-manager";
import { StatusPanel } from "./status-panel";
import { TripEditor } from "./trip-editor";

// The trip helper waits up to 50 seconds for the AI, in a server action of this page (spec 0038).
export const maxDuration = 60;

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ form?: string | string[] }>;
};

// AC-3 to AC-7: one page to edit a trip, publish or unpublish, preview, and delete a never published
// draft. Spec 0031: a standard trip shows its form; a trip from before the form keeps the old editor
// and can be opened in the form (`?form=1`).
export default async function TripEditorPage({ params, searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = tripIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [trip, editor, destinations, departures, query] = await Promise.all([
    getTripForEditor(supabase, id.data),
    tripFormProps(supabase, id.data, "admin", "en"),
    listDestinations(supabase),
    adminTripDepartures(supabase, id.data),
    searchParams,
  ]);
  if (!trip || !editor) {
    // Spec 0033: the lists and charts link every trip here; a custom trip is read on its booking.
    const reference = await customTripBooking(supabase, id.data);
    if (reference) redirect({ href: `/admin/bookings/${reference}`, locale: "en" });
    notFound();
  }
  const inForm = trip.standard || query.form === "1";
  const live = editor.form.live;

  // Server clock, so the "sales closed" marks and the earliest pickable date match the database.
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
      standard={standardDates(live)}
    />
  );

  const t = await getTranslations({ locale: "en", namespace: "admin.trips" });
  const media = [...trip.media].sort(
    (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
  );
  const photoCount = media.filter((item) => item.kind === "photo").length;
  const missing = publishReadiness(trip, photoCount);
  const coverId = galleryOrder(media).find((item) => item.kind === "photo")?.id ?? null;

  return (
    <EditorDirtyProvider>
      <div className="flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <Link
            href="/admin/trips"
            className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("editor.back")}
          </Link>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-h1 font-bold text-primary md:text-h1-lg" lang="en">
                  {trip.title}
                </h1>
                <TripStatusBadge status={trip.status} label={t(`status.${trip.status}`)} />
              </div>
              <p className="text-body text-ink-muted">
                {t("editor.agencyLine", {
                  agency: trip.agency.name,
                  destination: trip.destination.name,
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              {(!trip.standard || live) && (
                <Link
                  href={`/admin/trips/${trip.id}/preview`}
                  className={buttonClasses("secondary")}
                >
                  {t("editor.preview")}
                </Link>
              )}
              {trip.status === "published" && !trip.agency_disabled_at && (
                <Link
                  href={`/trips/${trip.slug}`}
                  target="_blank"
                  className={buttonClasses("secondary")}
                >
                  {t("editor.viewPublic")}
                </Link>
              )}
            </div>
          </div>
          {trip.agency_disabled_at && <Notice tone="error">{t("editor.agencyDisabled")}</Notice>}
        </header>

        {/* Admin dashboard plan: how this trip is doing, before the editor. */}
        {trip.first_published_at !== null && (
          <Suspense fallback={<KpiSkeleton label={t("editor.back")} />}>
            <PerformancePanel tripId={trip.id} />
          </Suspense>
        )}

        {inForm && (
          <TripForm
            {...editor.props}
            dateTimes={comingTimes(departures)}
            datesPanel={trip.standard && live ? datesPanel : undefined}
          />
        )}

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-8">
            {!inForm && (
              <>
                <MediaManager
                  owner={{ kind: "trip", id: trip.id }}
                  title={trip.title}
                  media={media}
                  coverId={coverId}
                />
                <TripEditor
                  trip={trip}
                  destinations={destinations}
                  slugLocked={trip.first_published_at !== null}
                />
              </>
            )}
            {/* Spec 0034: a standard trip's dates box sits in the form's Pricing step. */}
            {!trip.standard && datesPanel}
            <DeleteTripPanel tripId={trip.id} wasPublished={trip.first_published_at !== null} />
          </div>
          <aside className="flex flex-col gap-6 lg:sticky lg:top-6">
            <StatusPanel
              key={missing.join(",")}
              tripId={trip.id}
              status={trip.status}
              missing={missing}
              firstPublished={trip.first_published_at ? formatCairo(trip.first_published_at) : null}
              hiddenByAdmin={trip.hidden_by_admin}
              inForm={inForm}
            />
            {trip.standard ? (
              <FeaturedToggle tripId={trip.id} featured={trip.is_featured} />
            ) : (
              <section
                aria-labelledby="standard-form"
                className="flex flex-col items-start gap-3 rounded-card bg-surface p-5 shadow-card"
              >
                <h2 id="standard-form" className="text-h3 font-bold text-ink">
                  {t("form.moveTitle")}
                </h2>
                {!inForm && <p className="text-small text-ink-muted">{t("form.moveBody")}</p>}
                <Link
                  href={`/admin/trips/${trip.id}${inForm ? "" : "?form=1"}`}
                  className={buttonClasses("secondary")}
                >
                  {t(inForm ? "form.old" : "form.move")}
                </Link>
              </section>
            )}
          </aside>
        </div>
      </div>
    </EditorDirtyProvider>
  );
}
