import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StartTrip } from "@/components/trip-form/start-trip";
import { ChevronStartIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { loadPortalTrips } from "@/lib/portal/queries";
import { requirePortalPage } from "@/lib/portal/session";
import { createClient } from "@/lib/supabase/server";
import { openDestinations } from "@/lib/trips/standard/form-props";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { tripFormMessages, tripWords } from "@/lib/trips/standard/words";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("trips.new")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0031: an agency starts a trip from its destination, or from the answers of a trip it already
// has (the server always uses its own agency); the form asks everything else.
export default async function PortalNewTrip({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requirePortalPage(locale);
  const [{ options }, trips, messages, w] = await Promise.all([
    loadTripOptions(await createClient()),
    loadPortalTrips(),
    tripFormMessages(locale),
    tripWords(locale),
  ]);
  const t = await getTranslations({ locale, namespace: "portal" });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/portal/trips"
          className="inline-flex min-h-11 items-center gap-1 self-start rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ChevronStartIcon className="size-4" />
          {t("trip.back")}
        </Link>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("trips.new")}</h1>
        <p className="max-w-prose text-body text-ink-muted">
          {w("start.intro", { brand: brand.name[locale] })}
        </p>
      </div>
      <StartTrip
        messages={messages}
        editPath="portal"
        destinations={openDestinations(options).map((item) => ({
          value: item.slug,
          label: (locale === "ar" ? item.nameAr : null) ?? item.name,
        }))}
        trips={trips.map((trip) => ({ value: trip.id, label: trip.title }))}
      />
    </div>
  );
}
