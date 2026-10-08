import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Notice } from "@/components/ui/notice";
import { TripPageView } from "@/components/trips/trip-page-view";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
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
  const trip = await loadTripPage(await createClient(), { id: id.data });
  if (!trip) notFound();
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
        <TripPageView trip={trip} locale="en" preview />
      </div>
    </div>
  );
}
