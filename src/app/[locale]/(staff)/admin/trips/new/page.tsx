import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { activeAgencies, listDestinations } from "@/lib/trips/queries";
import { CreateTripForm } from "./create-trip-form";

// AC-2: a new draft needs an active agency, a destination, a title, and a slug.
export default async function NewTripPage() {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const supabase = await createClient();
  const [agencies, destinations] = await Promise.all([
    activeAgencies(supabase),
    listDestinations(supabase),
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
        <p className="mt-2 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </header>

      <section className="max-w-3xl rounded-card bg-surface p-5 shadow-card md:p-6">
        {agencies.length === 0 ? (
          <p className="text-body text-ink-muted">{t("noAgencies")}</p>
        ) : (
          <CreateTripForm agencies={agencies} destinations={destinations} />
        )}
      </section>
    </div>
  );
}
