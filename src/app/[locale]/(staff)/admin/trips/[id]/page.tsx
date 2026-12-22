import { notFound } from "next/navigation";
import { Suspense } from "react";
import { KpiSkeleton } from "@/components/admin/kpi-card";
import { PerformancePanel } from "@/components/admin/performance-panel";
import { platform } from "@/config/platform";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { buttonClasses } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { adminTripDepartures } from "@/lib/departures/queries";
import { cairoToday, salesCloseBefore } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { galleryOrder } from "@/lib/trips/content";
import { getTripForEditor, listDestinations } from "@/lib/trips/queries";
import { publishReadiness } from "@/lib/trips/readiness";
import { tripIdSchema } from "@/lib/trips/schemas";
import { TripStatusBadge } from "../trip-status-badge";
import { DeleteTripPanel } from "./delete-trip-panel";
import { DeparturesPanel } from "./departures-panel";
import { EditorDirtyProvider } from "./editor-dirty";
import { MediaManager } from "../../media-manager";
import { StatusPanel } from "./status-panel";
import { TripEditor } from "./trip-editor";

type Props = { params: Promise<{ id: string }> };

// AC-3 to AC-7: one page to edit every field, manage media, publish or unpublish, preview, and
// delete a never published draft.
export default async function TripEditorPage({ params }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = tripIdSchema.safeParse((await params).id);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [trip, destinations, departures] = await Promise.all([
    getTripForEditor(supabase, id.data),
    listDestinations(supabase),
    adminTripDepartures(supabase, id.data),
  ]);
  if (!trip) notFound();

  // Server clock, so the "sales closed" marks and the earliest pickable date match the database.
  const now = new Date();
  const closeBefore = salesCloseBefore(now, platform.bookingCutoffHours).toISOString();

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
              <Link href={`/admin/trips/${trip.id}/preview`} className={buttonClasses("secondary")}>
                {t("editor.preview")}
              </Link>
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

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex flex-col gap-8">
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
            <DeparturesPanel
              tripId={trip.id}
              departures={departures}
              today={cairoToday(now)}
              salesCloseBefore={closeBefore}
              cutoffHours={platform.bookingCutoffHours}
              unlimited={trip.unlimited_seats}
              tripPrices={{
                adultPiasters: trip.price_per_person_piasters,
                childPiasters:
                  trip.child_max_age === null ? null : trip.child_price_per_person_piasters,
              }}
            />
            <DeleteTripPanel tripId={trip.id} wasPublished={trip.first_published_at !== null} />
          </div>
          <aside className="lg:sticky lg:top-6">
            <StatusPanel
              key={missing.join(",")}
              tripId={trip.id}
              status={trip.status}
              missing={missing}
              firstPublished={trip.first_published_at ? formatCairo(trip.first_published_at) : null}
              hiddenByAdmin={trip.hidden_by_admin}
            />
          </aside>
        </div>
      </div>
    </EditorDirtyProvider>
  );
}
