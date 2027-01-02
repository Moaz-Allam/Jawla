import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { boxWords, REJECT_REASONS, type RejectReason } from "@/lib/trips/standard/lists";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { photosToCheck } from "@/lib/trips/standard/review-queries";
import { tripWords } from "@/lib/trips/standard/words";
import { PhotoReview } from "./photo-review";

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
  const [{ trips, total }, { options }, t, w] = await Promise.all([
    photosToCheck(supabase),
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
      // Spec 0035: the agency's own words (a place, a stay, an activity) stand for themselves.
      if (kind === "typed") return part.slice("typed:".length);
      if ((kind === "place" || kind === "stay") && code === "other") {
        return part.slice(`${kind}:other:`.length);
      }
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
                            label: w(
                              `boxes.${boxWords(photo.slot).key}.label`,
                              boxWords(photo.slot).values,
                            ),
                            hint: w(`boxes.${boxWords(photo.slot).key}.hint`, {
                              ...boxWords(photo.slot).values,
                              brand: brand.name.en,
                            }),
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
