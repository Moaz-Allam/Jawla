import Image from "next/image";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  CheckIcon,
  ClockIcon,
  CrossCircleIcon,
  InfoIcon,
  PinIcon,
  TicketIcon,
} from "@/components/ui/icons";
import type { PaidLine, PlanStep, StandardPage } from "@/lib/trips/standard/compose";

// The parts of a standard trip page (spec 0031), without their headings: the public page, the form's
// "What travelers will read" previews, and the check page all draw the same sentences from here.
// Every text comes from the writer (`compose`), already in the page's language.

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-body text-ink">
      {icon}
      <span className="min-w-0">{children}</span>
    </li>
  );
}

const check = <CheckIcon className="mt-0.5 size-5 shrink-0 text-success" />;
const cross = <CrossCircleIcon className="mt-0.5 size-5 shrink-0 text-ink-muted" />;
const info = <InfoIcon className="mt-0.5 size-5 shrink-0 text-primary" />;

export function Sentences({ lines, icon }: { lines: string[]; icon: "check" | "cross" | "info" }) {
  const drawn = { check, cross, info }[icon];
  return (
    <ul className="flex flex-col gap-2.5">
      {lines.map((line) => (
        <Line key={line} icon={drawn}>
          {line}
        </Line>
      ))}
    </ul>
  );
}

/** Spec 0039: what a price in dollars or euros is in pounds today, by add-on key. */
export type PoundEstimates = Record<string, { price?: string; foreign?: string }>;

export function PaidLines({
  lines,
  estimates = {},
}: {
  lines: PaidLine[];
  estimates?: PoundEstimates;
}) {
  const t = useTranslations("trip.standard");
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2.5">
        {lines.map((line) => (
          <Line key={line.text} icon={cross}>
            {line.text}
            {line.price && <strong className="block text-small font-semibold">{line.price}</strong>}
            {line.key && estimates[line.key]?.price && (
              <span className="block text-small text-ink-muted">{estimates[line.key]!.price}</span>
            )}
            {/* Spec 0034: the non-Egyptians' price, as clearly as the Egyptians'. */}
            {line.foreign && (
              <strong className="block text-small font-semibold">{line.foreign}</strong>
            )}
            {line.key && estimates[line.key]?.foreign && (
              <span className="block text-small text-ink-muted">
                {estimates[line.key]!.foreign}
              </span>
            )}
          </Line>
        ))}
      </ul>
      {lines.some((line) => line.price) && (
        <p className="text-small text-ink-muted">
          {t(lines.some((line) => line.addOn) ? "addOnNote" : "paidOnDay")}
        </p>
      )}
    </div>
  );
}

/**
 * The stops as a timeline; an overnight trip gets a line for each day. `prices` off: a booking keeps
 * the costs it was made with, so its plan never shows what the trip asks today (rule 2).
 */
/** Spec 0040: a day's photos, shown in a row that swipes under that day of the plan. */
export type DayPhoto = { src: string; alt: string; width: number; height: number };

export function Plan({
  steps,
  prices = true,
  dayPhotos = {},
}: {
  steps: PlanStep[];
  prices?: boolean;
  dayPhotos?: Record<number, DayPhoto[]>;
}) {
  const t = useTranslations("trip.standard");
  const hasExtras = steps.some((step) => step.extras.length > 0);
  const online = steps.some((step) => step.extras.some((extra) => extra.addOn));
  return (
    <div className="flex flex-col gap-5">
      <ol className="relative flex flex-col gap-6 border-s-2 border-primary/20 ps-5">
        {steps.map((step, index) => (
          <li key={index} className="relative flex flex-col gap-1.5">
            <span
              aria-hidden="true"
              className="absolute -start-[1.6875rem] top-1.5 size-3 rounded-full border-2 border-surface bg-primary"
            />
            {step.day !== null && step.day !== steps[index - 1]?.day && (
              <p className="text-small font-semibold text-primary">
                {t("day", { day: String(step.day) })}
              </p>
            )}
            <p className="flex flex-wrap items-baseline gap-x-2 text-body font-semibold text-ink">
              {step.time && <time dir="ltr">{step.time}</time>}
              <span>{step.title}</span>
              {step.duration && (
                <span className="inline-flex items-center gap-1 text-small font-normal text-ink-muted">
                  <ClockIcon className="size-4" />
                  {step.duration}
                </span>
              )}
            </p>
            {step.text && <p className="max-w-prose text-body text-ink">{step.text}</p>}
            {prices && step.ticket && (
              <p className="flex items-start gap-1.5 text-small text-ink-muted">
                <TicketIcon className="mt-0.5 size-4 shrink-0" />
                {step.ticket}
              </p>
            )}
            {step.extras.length > 0 && (
              <div className="text-small text-ink-muted">
                <p className="font-semibold text-ink">{t("extras")}</p>
                <ul className="list-disc ps-5">
                  {step.extras.map((extra) => (
                    <li key={extra.text}>
                      {extra.text}
                      {prices && extra.price && (
                        <>
                          {" · "}
                          <strong className="font-semibold text-ink">{extra.price}</strong>
                        </>
                      )}
                      {prices && extra.foreign && (
                        <>
                          {" · "}
                          <strong className="font-semibold text-ink">{extra.foreign}</strong>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {step.photosOfDay !== undefined && (dayPhotos[step.photosOfDay]?.length ?? 0) > 0 && (
              <DayPhotoRow photos={dayPhotos[step.photosOfDay]!} />
            )}
          </li>
        ))}
      </ol>
      {hasExtras && (
        <p className="text-small text-ink-muted">{t(online ? "extrasNoteOnline" : "extrasNote")}</p>
      )}
    </div>
  );
}

export function Meeting({
  page,
  children,
}: {
  page: Pick<StandardPage, "meeting" | "transport" | "returns">;
  /** The map link, on the public page. */
  children?: ReactNode;
}) {
  const t = useTranslations("trip.standard");
  const rows = [
    ["meeting", page.meeting],
    ["transport", page.transport],
    ["returns", page.returns],
  ] as const;
  return (
    <dl className="flex flex-col gap-4">
      {rows.map(
        ([key, text]) =>
          text && (
            <div key={key} className="flex items-start gap-3">
              <PinIcon className="mt-0.5 size-5 shrink-0 text-primary" />
              <div>
                <dt className="text-small text-ink-muted">{t(key)}</dt>
                <dd className="text-body font-semibold text-ink">{text}</dd>
                {key === "meeting" && children}
              </div>
            </div>
          ),
      )}
    </dl>
  );
}

/** Group size, guide, ages, and fitness, each a full phrase. */
export function Facts({
  page,
}: {
  page: Pick<StandardPage, "people" | "running" | "languages" | "ages" | "effort">;
}) {
  const t = useTranslations("trip.standard");
  const rows = [
    ["people", page.people, page.running],
    ["languages", page.languages, null],
    ["ages", page.ages, null],
    ["effort", page.effort, null],
  ] as const;
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {rows.map(
        ([key, text, more]) =>
          text && (
            <div key={key} className="flex flex-col gap-0.5">
              <dt className="text-small text-ink-muted">{t(key)}</dt>
              <dd className="text-body font-semibold text-ink">{text}</dd>
              {more && <dd className="text-small text-ink-muted">{more}</dd>}
            </div>
          ),
      )}
    </dl>
  );
}

/** Spec 0040: the photos of one day, side by side, swiped on a phone. */
function DayPhotoRow({ photos }: { photos: DayPhoto[] }) {
  return (
    <ul className="-me-5 mt-2 flex snap-x snap-mandatory gap-3 overflow-x-auto pe-5 pb-2">
      {photos.map((photo) => (
        <li
          key={photo.src}
          className="relative aspect-[4/3] w-64 shrink-0 snap-start overflow-hidden rounded-control bg-muted sm:w-72"
        >
          <Image src={photo.src} alt={photo.alt} fill sizes="18rem" className="object-cover" />
        </li>
      ))}
    </ul>
  );
}
