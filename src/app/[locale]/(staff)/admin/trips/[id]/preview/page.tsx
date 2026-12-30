import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicSurface } from "@/components/public/public-surface";
import { Notice } from "@/components/ui/notice";
import { TripPageView } from "@/components/trips/trip-page-view";
import { Link } from "@/i18n/navigation";
import { platform } from "@/config/platform";
import { requireStaffPage } from "@/lib/auth/session";
import { sellingPrices } from "@/lib/departures/prices";
import { adminTripDepartures } from "@/lib/departures/queries";
import { salesCloseBefore } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { loadTripPage } from "@/lib/trips/queries";
import { tripIdSchema } from "@/lib/trips/schemas";

type Props = { params: Promise<{ id: string }> };

// AC-9: the real public page component for a trip in any status, admins only. The staff layout
// makes it noindex; no `trip_viewed` is sent. Empty fields show "Missing: <field>".
export default async function TripPreviewPage({ params }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = tripIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const supabase = await createClient();
  const trip = await loadTripPage(supabase, { id: id.data });
  // A custom trip (spec 0033) has no public page to preview.
  if (!trip || (trip.status as string) === "private") notFound();
  // What tourists would see once published: scheduled departures beyond the sales cutoff.
  const cutoff = salesCloseBefore(new Date(), platform.bookingCutoffHours).getTime();
  const departures = (await adminTripDepartures(supabase, trip.id))
    .filter((d) => d.status === "scheduled" && Date.parse(d.departsAt) > cutoff)
    .flatMap((d) => {
      // Spec 0024: each date at the price it would sell at (an unpriced draft shows no dates).
      const prices = sellingPrices(
        {
          adultPiasters: trip.price_per_person_piasters,
          childPiasters: trip.child_max_age === null ? null : trip.child_price_per_person_piasters,
        },
        d,
      );
      return prices
        ? [{ id: d.id, departsAt: d.departsAt, available: d.available, ...prices }]
        : [];
    });
  const t = await getTranslations({ locale: "en", namespace: "admin.trips" });

  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info" className="flex flex-wrap items-center justify-between gap-3">
        <span>{t("preview.banner", { status: t(`status.${trip.status}`) })}</span>
        <Link
          href={`/admin/trips/${trip.id}`}
          className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("preview.back")}
        </Link>
      </Notice>
      <div className="-mx-4 border-y border-ink-muted/20 md:mx-0 md:border">
        {/* Spec 0013 AC-1: the preview shows the real customer look. */}
        <PublicSurface className="">
          <TripPageView trip={trip} locale="en" departures={departures} preview />
        </PublicSurface>
      </div>
    </div>
  );
}
