import { getTranslations, setRequestLocale } from "next-intl/server";
import { ContentImageField } from "../content-image-field";
import { CopyMediaButton } from "./copy-media-button";
import { CustomTripsSwitch } from "./custom-trips-switch";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { CONTENT_IMAGE_EDGE } from "@/lib/content/schemas";
import { CUSTOM_TRIPS_MODES } from "@/lib/custom-trips/schemas";
import { createClient } from "@/lib/supabase/server";

// Spec 0005 AC-13: the home page settings admins control (the hero image) and where featured
// trips are chosen.
export default async function AdminHomePage() {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const t = await getTranslations({ locale: "en", namespace: "admin.homePage" });
  const supabase = await createClient();
  const [{ data, error }, agencies, testAgency] = await Promise.all([
    supabase.from("site_settings").select("hero_image_path, custom_trips").maybeSingle(),
    supabase.from("agencies").select("id, name").is("disabled_at", null).order("name"),
    supabase.schema("api").rpc("custom_trips_test_agency"),
  ]);
  if (agencies.error)
    throw new Error(`Reading the agencies failed (${agencies.error.code ?? "unknown"}).`);
  if (testAgency.error)
    throw new Error(`Reading the test agency failed (${testAgency.error.code ?? "unknown"}).`);
  if (error) throw new Error(`Reading the site settings failed (${error.code ?? "unknown"}).`);

  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";
  const cardTitle = "mb-2 text-h2 font-bold text-ink md:text-h2-lg";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>

      <section aria-labelledby="home-hero" className={card}>
        <h2 id="home-hero" className={cardTitle}>
          {t("heroTitle")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("heroBody")}</p>
        <ContentImageField
          target="hero"
          imagePath={data?.hero_image_path ?? null}
          maxEdge={CONTENT_IMAGE_EDGE.hero}
        />
      </section>

      <section aria-labelledby="home-featured" className={card}>
        <h2 id="home-featured" className={cardTitle}>
          {t("featuredTitle")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("featuredBody")}</p>
        <Link href="/admin/trips" className={buttonClasses("secondary")}>
          {t("openTrips")}
        </Link>
      </section>

      <section aria-labelledby="home-custom-trips" className={card}>
        <h2 id="home-custom-trips" className={cardTitle}>
          {t("customTrips.title")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("customTrips.body")}</p>
        <CustomTripsSwitch
          mode={CUSTOM_TRIPS_MODES.find((mode) => mode === data?.custom_trips) ?? "off"}
          testAgencyId={(testAgency.data as string | null) ?? null}
          agencies={agencies.data ?? []}
        />
      </section>

      <section aria-labelledby="home-media" className={card}>
        <h2 id="home-media" className={cardTitle}>
          {t("copyMediaTitle")}
        </h2>
        <p className="mb-4 max-w-2xl text-small text-ink-muted">{t("copyMediaBody")}</p>
        <CopyMediaButton />
      </section>
    </div>
  );
}
