import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { REJECT_REASONS, type RejectReason } from "@/lib/trips/standard/lists";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { photosToCheck, typedToCheck } from "@/lib/trips/standard/review-queries";
import { tripWords } from "@/lib/trips/standard/words";
import { PhotoReview } from "./photo-review";
import { TypedReview } from "./typed-review";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.photos" });
  return { title: t("metaTitle") };
}

// Spec 0031 (owner 2026-12-28): an admin looks at every photo an agency sends before travelers see it.
// The form already checked its shape and size; this is for what software cannot tell: text on the
// picture, no people, the wrong place, a copied or generated picture.
export default async function AdminPhotosPage() {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const supabase = await createClient();
  const [{ trips, total }, typed, { options }, t, w] = await Promise.all([
    photosToCheck(supabase),
    typedToCheck(supabase),
    loadTripOptions(supabase),
    getTranslations({ locale: "en", namespace: "admin.photos" }),
    tripWords("en"),
  ]);
  const reasons = Object.fromEntries(
    REJECT_REASONS.map((reason) => [reason, w(`lists.reject.${reason}`)]),
  ) as Record<RejectReason, string>;
  /** What the trip's plan says the picture must show, in words. */
  const subjectWords = (subject: string[]): string => {
    const name = (part: string): string | undefined => {
      const [kind, code = ""] = part.split(":");
      if (kind === "place") return options.places.find((item) => item.code === code)?.label;
      if (kind === "do") return options.activities.find((item) => item.code === code)?.label;
      if (kind === "vehicle") return w(`lists.vehicles.${code}.label`);
      if (kind === "stay") return w(`lists.stays.${code}.label`);
      return options.destinations.find((item) => item.slug === code)?.name;
    };
    return subject.flatMap((part) => name(part) ?? []).join(" · ");
  };
  const never = [1, 2, 3, 4, 5, 6].map((n) => w(`photoRules.never${n}`));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">
          {t("intro", { brand: brand.name.en })}
        </p>
      </div>

      <section
        aria-labelledby="photo-rules"
        className="rounded-card bg-surface p-5 shadow-card md:p-6"
      >
        <h2 id="photo-rules" className="text-h3 font-bold text-ink">
          {t("sendBackIf")}
        </h2>
        <ul className="mt-2 list-disc ps-5 text-body text-ink sm:columns-2">
          {never.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>

      {/* Spec 0034: activities agencies typed; a page shows one only once it is approved here. */}
      {typed.length > 0 && (
        <section
          aria-labelledby="typed-activities"
          className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
        >
          <div>
            <h2 id="typed-activities" className="text-h3 font-bold text-ink">
              {t("typed.title")}
            </h2>
            <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("typed.intro")}</p>
          </div>
          <ul className="flex flex-col gap-5">
            {typed.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 border-t border-ink-muted/20 pt-4">
                <p className="text-small text-ink-muted">
                  <Link
                    href={`/admin/trips/${item.trip.id}`}
                    className="font-semibold text-primary underline underline-offset-4"
                  >
                    {item.trip.title}
                  </Link>{" "}
                  · {item.trip.agency}
                </p>
                <TypedReview id={item.id} text={item.text} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {trips.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 bg-surface p-5 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <>
          <p className="text-body text-ink">{t("count", { count: total })}</p>
          {trips.map((trip) => (
            <section
              key={trip.id}
              aria-labelledby={`trip-${trip.id}`}
              className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
            >
              <div className="flex flex-wrap items-center gap-3">
                <h2 id={`trip-${trip.id}`} className="text-h3 font-bold text-ink">
                  <Link
                    href={`/admin/trips/${trip.id}`}
                    dir="auto"
                    className="rounded-control underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {trip.title}
                  </Link>
                </h2>
                {trip.submitted && <StatusBadge tone="warning">{t("submitted")}</StatusBadge>}
                <span className="text-small text-ink-muted">{trip.agencyName}</span>
              </div>
              <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {trip.photos.map((photo) => (
                  <PhotoReview
                    key={photo.id}
                    photo={photo}
                    shows={subjectWords(photo.subject)}
                    reasons={reasons}
                    box={
                      photo.slot
                        ? {
                            label: w(`boxes.${photo.slot}.label`),
                            hint: w(`boxes.${photo.slot}.hint`, { brand: brand.name.en }),
                          }
                        : { label: t("video"), hint: t("videoHint") }
                    }
                  />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
