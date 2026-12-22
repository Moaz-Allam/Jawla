import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { CONTENT_IMAGE_EDGE } from "@/lib/content/schemas";
import { destinationsWithTrips } from "@/lib/discovery/home";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { createClient } from "@/lib/supabase/server";
import { ContentImageField } from "../content-image-field";
import { CreateDestinationForm, ImageCreditForm, RenameDestinationForm } from "./destination-forms";

// Spec 0005 AC-13: every destination with its visible trip count (counted from the same anonymous
// read as the public pages, so drafts never count), add, rename, and its image.
export default async function AdminDestinationsPage() {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const t = await getTranslations({ locale: "en", namespace: "admin.destinations" });
  const { data, error } = await (
    await createClient()
  )
    .from("destinations")
    .select("id, slug, name, name_ar, image_path, image_credit, image_credit_url")
    .order("name");
  if (error) throw new Error(`Reading destinations failed (${error.code ?? "unknown"}).`);
  const visible = new Map(
    destinationsWithTrips(await loadVisibleTrips()).map((summary) => [
      summary.id,
      summary.tripCount,
    ]),
  );

  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>

      <section aria-labelledby="destination-add" className={card}>
        <h2 id="destination-add" className="mb-4 text-h2 font-bold text-ink md:text-h2-lg">
          {t("addTitle")}
        </h2>
        <CreateDestinationForm />
      </section>

      <ul className="grid gap-4 xl:grid-cols-2">
        {data.map((destination) => (
          <li key={destination.id} className={`${card} flex flex-col gap-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 lang="en" className="text-h2 font-bold text-ink md:text-h2-lg">
                  {destination.name}
                </h2>
                <p className="text-small text-ink-muted" dir="ltr">
                  /destinations/{destination.slug}
                </p>
                <p className="text-small text-ink-muted">
                  {t("visibleTrips", { count: visible.get(destination.id) ?? 0 })}
                </p>
              </div>
              <Link
                href={`/destinations/${destination.slug}`}
                className="inline-flex min-h-11 items-center rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {t("viewPublic")}
              </Link>
            </div>
            <RenameDestinationForm
              id={destination.id}
              name={destination.name}
              nameAr={destination.name_ar}
            />
            <div className="flex flex-col gap-3">
              <h3 className="text-body font-semibold text-ink">{t("imageTitle")}</h3>
              <ContentImageField
                target="destination"
                destinationId={destination.id}
                imagePath={destination.image_path}
                maxEdge={CONTENT_IMAGE_EDGE.destination}
              />
            </div>
            {/* Spec 0026: a credit belongs to a photo, so the form shows once there is one. */}
            {destination.image_path && (
              <div className="flex flex-col gap-3">
                <h3 className="text-body font-semibold text-ink">{t("creditTitle")}</h3>
                <ImageCreditForm
                  key={`${destination.image_path}:${destination.image_credit ?? ""}`}
                  id={destination.id}
                  credit={destination.image_credit}
                  creditUrl={destination.image_credit_url}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
