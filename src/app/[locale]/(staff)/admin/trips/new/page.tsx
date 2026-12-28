import { getTranslations, setRequestLocale } from "next-intl/server";
import { StartTrip } from "@/components/trip-form/start-trip";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { activeAgencies } from "@/lib/trips/queries";
import { openDestinations } from "@/lib/trips/standard/form-props";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { tripFormMessages, tripWords } from "@/lib/trips/standard/words";

// Spec 0031: a new trip needs an active agency and a destination; the form asks everything else.
export default async function NewTripPage() {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const supabase = await createClient();
  const [agencies, { options }, messages, w] = await Promise.all([
    activeAgencies(supabase),
    loadTripOptions(supabase),
    tripFormMessages("en"),
    tripWords("en"),
  ]);
  const t = await getTranslations({ locale: "en", namespace: "admin.trips.create" });

  return (
    <div className="flex flex-col gap-8">
      <header>
        <Link
          href="/admin/trips"
          className="inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("back")}
        </Link>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-body text-ink-muted">
          {w("start.intro", { brand: brand.name.en })}
        </p>
      </header>
      {agencies.length === 0 ? (
        <p className="text-body text-ink-muted">{t("noAgencies")}</p>
      ) : (
        <StartTrip
          messages={messages}
          editPath="admin"
          agencies={agencies.map((agency) => ({ value: agency.id, label: agency.name }))}
          destinations={openDestinations(options).map((item) => ({
            value: item.slug,
            label: item.name,
          }))}
        />
      )}
    </div>
  );
}
