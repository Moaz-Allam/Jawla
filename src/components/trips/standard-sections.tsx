import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ClockIcon } from "@/components/ui/icons";
import { type PriceRates, pricePiasters } from "@/lib/bookings/add-ons";
import { formatEgp } from "@/lib/trips/format";
import type { StandardPage } from "@/lib/trips/standard/compose";
import { SectionHeading } from "./section-heading";
import {
  type DayPhoto,
  Facts,
  Meeting,
  PaidLines,
  Plan,
  type PoundEstimates,
  Sentences,
} from "./standard-parts";

// The body of a standard trip page (spec 0031), in the order travelers decide in: why go, is it for
// me, what happens, what is paid for, what to bring, where to be. Every sentence was written from the
// agency's answers in the page's language, so the section order and wording are the same on every trip.

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20 flex flex-col gap-5">
      <SectionHeading id={`${id}-title`}>{title}</SectionHeading>
      {children}
    </section>
  );
}

export function StandardSections({
  page,
  mapUrl,
  times,
  rates = {},
  locale,
  dayPhotos = {},
}: {
  /** Spec 0040: each day's photos, shown under that day of the plan. */
  dayPhotos?: Record<number, DayPhoto[]>;
  page: StandardPage;
  mapUrl: string | null;
  /** The departure times of the open dates, already written for the page's language. */
  times: ReactNode;
  /** Spec 0039: today's rates, to show a dollar or euro price in pounds. */
  rates?: PriceRates;
  locale: "en" | "ar";
}) {
  const t = useTranslations("trip.standard");
  // Spec 0039: an activity priced in dollars or euros also says what it is in pounds today, which is
  // what the checkout charges.
  const estimates: PoundEstimates = {};
  for (const addOn of page.addOns ?? []) {
    const about = (amount: number, currency: typeof addOn.currency) => {
      if (!currency) return undefined;
      const piasters = pricePiasters(amount, currency, rates);
      return piasters === null ? undefined : t("inPounds", { price: formatEgp(piasters, locale) });
    };
    const price = about(addOn.egp, addOn.currency);
    const foreign =
      addOn.foreignEgp === addOn.egp && addOn.foreignCurrency === addOn.currency
        ? undefined
        : about(addOn.foreignEgp, addOn.foreignCurrency);
    if (price || foreign) estimates[addOn.key] = { price, foreign };
  }
  const tPickup = useTranslations("trip.pickup");
  const before = [
    ["goodFor", page.goodFor, "check"],
    ["bring", page.bring, "check"],
    ["notAllowed", page.notAllowed, "cross"],
    ["notSuitable", page.notSuitable, "cross"],
    ["know", page.know, "info"],
  ] as const;

  return (
    <>
      <Section id="highlights" title={t("highlights")}>
        <Sentences lines={page.highlights} icon="check" />
      </Section>

      <Section id="expect" title={t("expect")}>
        <div className="rounded-card bg-muted p-5">
          <Facts page={page} />
        </div>
      </Section>

      <Section id="plan" title={t("plan")}>
        <Plan steps={page.plan} dayPhotos={dayPhotos} />
      </Section>

      <div id="details" className="scroll-mt-20 grid gap-12 md:grid-cols-2 md:gap-8">
        <Section id="included" title={t("included")}>
          <Sentences lines={page.included} icon="check" />
        </Section>
        {/* The price block links here from "+ mandatory fees paid on site". */}
        <Section id="extra-costs" title={t("notIncluded")}>
          <PaidLines lines={page.notIncluded} estimates={estimates} />
        </Section>
      </div>

      <Section id="prepare" title={t("prepare")}>
        <div className="grid gap-8 md:grid-cols-2">
          {before.map(
            ([key, lines, icon]) =>
              lines.length > 0 && (
                <div key={key} className="flex flex-col gap-3">
                  <h3 className="text-lead font-semibold text-ink">{t(key)}</h3>
                  <Sentences lines={lines} icon={icon} />
                </div>
              ),
          )}
        </div>
      </Section>

      <Section id="pickup" title={t("gettingThere")}>
        <div className="flex flex-col gap-4 rounded-card bg-muted p-5">
          <Meeting page={page}>
            {/* Spec 0035: with several cities, each city's meeting point has its own map link. */}
            {!mapUrl &&
              (page.meetingIn ?? [])
                .filter((item) => item.mapUrl?.startsWith("https://"))
                .map((item) => (
                  <dd key={item.city}>
                    <a
                      href={item.mapUrl!}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      {tPickup("mapFor", { place: item.text })}
                      <span className="sr-only"> {tPickup("mapNewTab")}</span>
                    </a>
                  </dd>
                ))}
            {mapUrl && (
              <dd>
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-control text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {tPickup("map")}
                  <span className="sr-only"> {tPickup("mapNewTab")}</span>
                </a>
              </dd>
            )}
          </Meeting>
          <p className="flex items-start gap-3 text-body text-ink">
            <ClockIcon className="mt-0.5 size-5 shrink-0 text-primary" />
            <span>
              <span className="block text-small text-ink-muted">{tPickup("timeLabel")}</span>
              {times}
            </span>
          </p>
        </div>
      </Section>
    </>
  );
}
