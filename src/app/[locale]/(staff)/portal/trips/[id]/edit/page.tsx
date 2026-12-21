import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DeleteTripPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/delete-trip-panel";
import { DeparturesPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/departures-panel";
import { EditorDirtyProvider } from "@/app/[locale]/(staff)/admin/trips/[id]/editor-dirty";
import { StatusPanel } from "@/app/[locale]/(staff)/admin/trips/[id]/status-panel";
import { TripEditor } from "@/app/[locale]/(staff)/admin/trips/[id]/trip-editor";
import { MediaManager } from "@/app/[locale]/(staff)/admin/media-manager";
import { buttonClasses } from "@/components/ui/button";
import { ChevronStartIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { adminTripDepartures } from "@/lib/departures/queries";
import { cairoToday, salesCloseBefore } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { galleryOrder } from "@/lib/trips/content";
import { getTripForEditor, listDestinations } from "@/lib/trips/queries";
import { publishReadiness } from "@/lib/trips/readiness";
import { tripIdSchema } from "@/lib/trips/schemas";

type Props = { params: Promise<{ locale: AppLocale; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("trips.edit")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Owner 2026-12-11: the agency's own trip editor, the same panels as Admin (row level security reads
// only its own trips, so another agency's id is not found). Live at once when published, unless an
// admin hid the trip; only admins feature a trip.
export default async function PortalTripEditor({ params }: Props) {
  const { locale, id: rawId } = await params;
  setRequestLocale(locale);
  const staff = await requireStaffPage("portal", locale);
  const id = tripIdSchema.safeParse(rawId);
  if (!id.success) notFound();

  const supabase = await createClient();
  const [trip, destinations, departures] = await Promise.all([
    getTripForEditor(supabase, id.data),
    listDestinations(supabase),
    adminTripDepartures(supabase, id.data),
  ]);
  if (!trip || trip.agency.id !== staff.agency?.id) notFound();

  const now = new Date();
  const closeBefore = salesCloseBefore(now, platform.bookingCutoffHours).toISOString();
  const t = await getTranslations({ locale, namespace: "portal" });
  const tTrips = await getTranslations({ locale, namespace: "admin.trips" });
  const media = [...trip.media].sort(
    (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
  );
  const photoCount = media.filter((item) => item.kind === "photo").length;
  const missing = publishReadiness(trip, photoCount);
  const coverId = galleryOrder(media).find((item) => item.kind === "photo")?.id ?? null;
  const basePath = `/portal/trips/${trip.id}`;

  return (
    <EditorDirtyProvider>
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
                {trip.title}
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
          {trip.agency_disabled_at && (
            <Notice tone="error">{tTrips("editor.agencyDisabled")}</Notice>
          )}
        </header>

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
              canFeature={false}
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
              departureBase={null}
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
              viewer="agency"
            />
          </aside>
        </div>
      </div>
    </EditorDirtyProvider>
  );
}
