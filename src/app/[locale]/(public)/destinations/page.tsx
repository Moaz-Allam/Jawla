import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState } from "@/components/discovery/listing-view";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { PhotoCredit } from "@/components/public/photo-credit";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { CtaBand, PageHero } from "@/components/public/story-sections";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { ArrowEndIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { standIn } from "@/config/stand-in-media";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { destinationsWithTrips, homeNumbers, tripLengthCounts } from "@/lib/discovery/home";
import { destinationName } from "@/lib/discovery/localized";
import { DEFAULT_LINK, DURATION_BUCKETS, listingQuery } from "@/lib/discovery/params";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";
import { formatNumber } from "@/lib/trips/format";
import { mediaUrl } from "@/lib/trips/media-url";

type Props = { params: Promise<{ locale: string }> };

// Spec 0013: the destinations index, the reference's Locations page filled with Leal's destinations
// (every destination with a visible trip), live counts, and "explore by trip length" in place of the
// reference's travel styles (Leal has no trip categories; duration buckets are real filters).

const SECTION = "mx-auto w-full max-w-page px-4 lg:px-8";
const TINTS = ["bg-butter", "bg-peach", "bg-blush", "bg-sky"] as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "destinations" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription", { brand: brand.name[locale] }),
    path: "/destinations",
    search: "",
    indexable: true,
    ogImage: null,
  });
}

export default async function DestinationsPage({ params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "destinations" });
  const tHome = await getTranslations({ locale, namespace: "discovery.home" });
  const tDuration = await getTranslations({ locale, namespace: "discovery.listing.duration" });

  const trips = await loadVisibleTrips();
  const destinations = destinationsWithTrips(trips);
  const numbers = homeNumbers(trips);
  const lengths = tripLengthCounts(trips);
  const first = destinations.find((d) => d.imagePath);
  const heroSrc = first?.imagePath ? mediaUrl(first.imagePath) : standIn.hero;
  const stats = [
    { label: tHome("design.numberPills.destinations"), value: numbers.destinations },
    { label: tHome("design.numberPills.agencies"), value: numbers.agencies },
    { label: tHome("design.numberLabels.trips"), value: numbers.trips },
  ];

  return (
    <>
      <PublicHeader locale={locale} overlay />
      <main className="relative flex flex-1 flex-col">
        <PageHero
          id="destinations-title"
          eyebrow={t("eyebrow")}
          imageSrc={heroSrc}
          credit={first?.imageCredit}
          intro={t("intro")}
          parts={{
            before: t("title.before"),
            accent: t("title.accent"),
            after: t("title.after"),
          }}
        />

        <section aria-label={t("eyebrow")} data-fade className={`${SECTION} py-16 lg:py-25`}>
          {destinations.length === 0 ? (
            <EmptyState
              title={t("empty")}
              hint={t("emptyHint")}
              action={{ href: "/trips", label: tHome("seeAll") }}
            />
          ) : (
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {destinations.map((destination, index) => (
                <li key={destination.id}>
                  <Link
                    href={`/destinations/${destination.slug}`}
                    className="group relative block aspect-[4/5] overflow-hidden rounded-card bg-muted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
                  >
                    <Image
                      src={
                        destination.imagePath
                          ? mediaUrl(destination.imagePath)
                          : standIn.categories[index % standIn.categories.length]!
                      }
                      alt=""
                      fill
                      sizes="(min-width: 1200px) 380px, (min-width: 1024px) 30vw, (min-width: 640px) 45vw, 100vw"
                      className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03]"
                    />
                    <PhotoCredit
                      credit={destination.imageCredit}
                      className="absolute end-3 top-3"
                    />
                    <span className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-pill bg-surface py-2 ps-5 pe-2">
                      <span className="flex flex-col">
                        <span
                          lang={destinationName(destination, locale).lang}
                          dir="auto"
                          className="font-display text-lead font-semibold text-ink"
                        >
                          {destinationName(destination, locale).text}
                        </span>
                        <span className="text-small text-ink-muted">
                          {tHome("tripCount", {
                            count: destination.tripCount,
                            number: formatNumber(destination.tripCount, locale),
                          })}
                        </span>
                      </span>
                      <span className="grid size-10 place-items-center rounded-full bg-primary text-surface transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5">
                        <ArrowEndIcon className="size-4" />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {numbers.trips > 0 && (
            <dl className="mt-16 grid gap-8 border-y border-dashed border-ink/20 py-10 text-center sm:grid-cols-3">
              {stats.map((stat) => (
                <div key={stat.label} className="flex flex-col-reverse gap-1">
                  <dt className="text-body text-ink-muted">{stat.label}</dt>
                  <dd className="font-accent text-display text-ink italic md:text-display-md rtl:not-italic">
                    {formatNumber(stat.value, locale)}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>

        {numbers.trips > 0 && (
          <section aria-labelledby="destinations-length" data-fade className={`${SECTION} pb-8`}>
            <div className="flex flex-col items-center gap-4 text-center">
              <Eyebrow>{t("lengthEyebrow")}</Eyebrow>
              <DisplayHeading
                id="destinations-length"
                parts={{ before: t("length.before"), accent: t("length.accent") }}
              />
            </div>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {DURATION_BUCKETS.filter((bucket) => lengths[bucket] > 0).map((bucket, index) => (
                <li key={bucket}>
                  <Link
                    href={`/trips${listingQuery({ ...DEFAULT_LINK, dur: [bucket] })}`}
                    className={`group flex h-full flex-col gap-6 rounded-card p-6 transition-transform duration-300 motion-safe:hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:p-8 ${TINTS[index % TINTS.length]}`}
                  >
                    <span className="font-display text-h3 font-semibold text-ink md:text-h3-md">
                      {tDuration(bucket)}
                    </span>
                    <span className="mt-auto flex items-center justify-between text-body text-ink-muted">
                      {t("lengthCount", {
                        count: lengths[bucket],
                        number: formatNumber(lengths[bucket], locale),
                      })}
                      <span className="grid size-10 place-items-center rounded-full bg-surface text-ink">
                        <ArrowEndIcon className="size-4" />
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <CtaBand
          id="destinations-cta"
          eyebrow={tHome("design.ctaEyebrow")}
          imageSrc={standIn.tours[1]!}
          parts={{
            before: tHome("design.cta.before"),
            accent: tHome("design.cta.accent"),
            after: tHome.has("design.cta.after") ? tHome("design.cta.after") : undefined,
          }}
        >
          <Link href="/trips" className={buttonClasses("light", "", { arrow: true })}>
            {tHome("seeAll")}
            <ButtonArrow tone="dark" />
          </Link>
        </CtaBand>
      </main>
      <PublicFooter locale={locale} destinations={destinations} />
    </>
  );
}
