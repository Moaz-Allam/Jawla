"use client";

import Image from "next/image";
import { Notice } from "@/components/ui/notice";
import { mediaUrl } from "@/lib/trips/media-url";
import { PHOTO_RULES } from "@/lib/trips/standard/lists";
import { type FormMedia, photoState } from "@/lib/trips/standard/photos";
import {
  CHAPTERS,
  type Chapter,
  type Clash,
  shownClashes,
  openQuestions,
  QUESTIONS,
  withoutUnasked,
} from "@/lib/trips/standard/questions";
import { formatNumber } from "@/lib/trips/format";
import { useLabel, useMinutesText, useTripForm } from "./context";
import { PagePreview } from "./preview";

/** A clash in words, with its numbers. */
export function useClashText() {
  const { options, w, locale } = useTripForm();
  const minutesText = useMinutesText();
  const label = useLabel();
  return (clash: Clash) => {
    const { minutes, total, day, max, meal, place, activity, from, until, age } =
      clash.values ?? {};
    return w(`clashes.${clash.id}`, {
      used: minutes === undefined ? "" : minutesText(minutes),
      total: total === undefined ? "" : minutesText(total),
      day: day === undefined ? "" : formatNumber(day, locale),
      max: max === undefined ? "" : formatNumber(max, locale),
      meal: meal ? w(`lists.meals.${meal}.label`) : "",
      place: label(options.places.find((item) => item.code === place)),
      activity: label(options.activities.find((item) => item.code === activity)),
      from: from ?? "",
      until: until ?? "",
      age: age === undefined ? "" : formatNumber(age, locale),
    });
  };
}

/** The whole page as travelers will read it, part by part, with what is still open in each. */
export function CheckPage({
  media,
  onEdit,
}: {
  media: FormMedia[];
  onEdit: (chapter: Chapter) => void;
}) {
  const { answers, options, w, locale } = useTripForm();
  const asked = withoutUnasked(answers, options);
  const open = openQuestions(answers, options);
  const wrong = shownClashes(asked, options);
  const clashText = useClashText();
  const photos = photoState(asked, media);

  const gaps = (chapter: Chapter): string[] => {
    if (chapter !== "photos") {
      const here = open.filter((question) => question.chapter === chapter);
      return here.map((question) => w(`questions.${question.id}.ask`));
    }
    if (photos.missing.length > 0) {
      const boxes = photos.missing.map((box) => w(`boxes.${box}.label`));
      return [w("form.photosMissing", { boxes: boxes.join(" · ") })];
    }
    return photos.complete
      ? []
      : [w("form.photosFew", { min: formatNumber(PHOTO_RULES.min, locale) })];
  };
  const chapterOf = new Map(QUESTIONS.map((question) => [question.id, question.chapter]));

  return (
    <div className="flex flex-col gap-5">
      {CHAPTERS.map((chapter) => {
        const missing = gaps(chapter);
        const here = wrong.filter((clash) => chapterOf.get(clash.question) === chapter);
        const name = w(`chapters.${chapter}`);
        return (
          <section
            key={chapter}
            aria-labelledby={`check-${chapter}`}
            className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 id={`check-${chapter}`} className="text-h3 font-bold text-ink">
                {name}
              </h3>
              <button
                type="button"
                aria-label={w("form.editPart", { part: name })}
                onClick={() => onEdit(chapter)}
                className="inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                {w("form.edit")}
              </button>
            </div>
            {(missing.length > 0 || here.length > 0) && (
              <Notice tone="error">
                {missing.length > 0 && chapter !== "photos" && <p>{w("form.openTitle")}</p>}
                <ul className={missing.length + here.length > 1 ? "list-disc ps-5" : ""}>
                  {missing.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                  {here.map((clash, index) => (
                    <li key={`${clash.id}-${index}`}>{clashText(clash)}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {chapter === "photos" ? (
              <PhotoStrip media={media} />
            ) : (
              <PagePreview chapter={chapter} />
            )}
          </section>
        );
      })}
    </div>
  );
}

function PhotoStrip({ media }: { media: FormMedia[] }) {
  const { w } = useTripForm();
  const photos = media.filter((item) => item.kind === "photo" && item.slot !== null);
  if (photos.length === 0) return null;
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {photos.map((photo) => (
        <li
          key={photo.id}
          className={`relative aspect-[4/3] overflow-hidden rounded-control border-2 bg-bg ${photo.review === "rejected" ? "border-danger" : "border-transparent"}`}
        >
          <Image
            src={mediaUrl(photo.path)}
            alt={w(`boxes.${photo.slot ?? "more"}.label`)}
            fill
            sizes="(min-width: 640px) 10rem, 30vw"
            className="object-cover"
          />
        </li>
      ))}
    </ul>
  );
}
