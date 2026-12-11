import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CreateTripForm } from "@/app/[locale]/(staff)/admin/trips/new/create-trip-form";
import { ChevronStartIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listDestinations } from "@/lib/trips/queries";

type Props = { params: Promise<{ locale: AppLocale }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("trips.new")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Owner 2026-12-11: an agency starts a draft of its own (the server always uses its own agency),
// then fills it in and publishes it from the editor.
export default async function PortalNewTrip({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireStaffPage("portal", locale);
  const destinations = await listDestinations(await createClient());
  const t = await getTranslations({ locale, namespace: "portal" });
  const tCreate = await getTranslations({ locale, namespace: "admin.trips.create" });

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
        <p className="max-w-prose text-body text-ink-muted">{tCreate("intro")}</p>
      </div>
      <section className="max-w-3xl rounded-card bg-surface p-5 shadow-card md:p-6">
        <CreateTripForm agencies={[]} destinations={destinations} basePath="/portal/trips" />
      </section>
    </div>
  );
}
