import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import {
  AgencySpotlightSection,
  CtaBand,
  NumbersBand,
  PageHero,
} from "@/components/public/story-sections";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { PeopleIcon, PinIcon, ShieldIcon, TicketIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { brandPhotos } from "@/config/brand-photos";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import { agencySpotlights, destinationsWithTrips, homeNumbers } from "@/lib/discovery/home";
import { loadVisibleTrips } from "@/lib/discovery/queries";
import { pageMetadata } from "@/lib/discovery/seo";

type Props = { params: Promise<{ locale: string }> };

// Spec 0013: About Leal, the reference's About page with Leal's own facts. Left out on purpose: the
// founding story, ratings, team bios, and the customer quote (none exist; rule 2). The wording follows the
// brand identity (phases 1 to 5, owner 2026-12-29): the belief, the purpose, and the four pillars.

const SECTION = "mx-auto w-full max-w-page px-4 lg:px-8";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "about" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription", { brand: brand.name[locale] }),
    path: "/about",
    search: "",
    indexable: true,
    ogImage: null,
  });
}

export default async function AboutPage({ params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "about" });
  const tHome = await getTranslations({ locale, namespace: "discovery.home" });
  const b = { brand: brand.name[locale] };

  const trips = await loadVisibleTrips();
  const numbers = homeNumbers(trips);
  const agencies = agencySpotlights(trips, locale, 6);
  const whatsApp = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    tHome("supportMessage", b),
  );
  const values = [
    { icon: ShieldIcon, tint: "bg-butter", title: t("value1Title"), body: t("value1Body") },
    { icon: TicketIcon, tint: "bg-peach", title: t("value2Title"), body: t("value2Body") },
    { icon: PinIcon, tint: "bg-sky", title: t("value3Title"), body: t("value3Body") },
    { icon: PeopleIcon, tint: "bg-blush", title: t("value4Title"), body: t("value4Body") },
  ];

  return (
    <>
      <PublicHeader locale={locale} overlay />
      <main className="relative flex flex-1 flex-col">
        <PageHero
          id="about-title"
          eyebrow={t("eyebrow")}
          imageSrc={brandPhotos.aboutHero}
          intro={t("intro", b)}
          parts={{ before: t("title.before"), accent: t("title.accent") }}
        />

        <section
          aria-labelledby="about-who"
          data-fade
          className={`${SECTION} grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-25`}
        >
          <div className="flex flex-col items-start gap-5">
            <Eyebrow>{t("whoEyebrow")}</Eyebrow>
            <DisplayHeading
              id="about-who"
              parts={{ before: t("who.before"), accent: t("who.accent") }}
            />
            <p className="max-w-xl text-lead text-ink-muted">{t("whoBody", b)}</p>
          </div>
          <div aria-hidden="true" className="relative mx-auto h-96 w-full max-w-md">
            <span className="absolute start-0 top-0 h-80 w-56 -rotate-3 overflow-hidden rounded-card">
              <Image
                src={brandPhotos.aboutWho[0]!}
                alt=""
                fill
                sizes="224px"
                className="object-cover"
              />
            </span>
            <span className="absolute end-0 bottom-0 h-80 w-56 rotate-3 overflow-hidden rounded-card ring-8 ring-bg">
              <Image
                src={brandPhotos.aboutWho[1]!}
                alt=""
                fill
                sizes="224px"
                className="object-cover"
              />
            </span>
          </div>
        </section>

        <section aria-labelledby="about-values" data-fade className={`${SECTION} pb-16 lg:pb-25`}>
          <div className="flex flex-col items-center gap-4 text-center">
            <Eyebrow>{t("valuesEyebrow")}</Eyebrow>
            <DisplayHeading
              id="about-values"
              parts={{
                before: t("values.before"),
                accent: t("values.accent"),
                after: t("values.after"),
              }}
            />
          </div>
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:gap-6">
            {values.map((value) => (
              <li
                key={value.title}
                className={`flex flex-col gap-4 rounded-card p-8 ${value.tint}`}
              >
                <span className="grid size-12 place-items-center rounded-full bg-surface">
                  <value.icon className="size-6 text-ink" />
                </span>
                <h3 className="font-display text-h3 font-semibold text-ink md:text-h3-md">
                  {value.title}
                </h3>
                <p className="text-body text-ink-muted">{value.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <NumbersBand locale={locale} numbers={numbers} />

        <AgencySpotlightSection
          locale={locale}
          agencies={agencies}
          id="about-agencies"
          eyebrow={t("agenciesEyebrow")}
          parts={{
            before: t("agencies.before"),
            accent: t("agencies.accent"),
            after: t("agencies.after", b),
          }}
        />

        <CtaBand
          id="about-cta"
          eyebrow={tHome("design.ctaEyebrow")}
          imageSrc={brandPhotos.aboutCta}
          body={t("ctaBody")}
          parts={{ before: t("cta.before"), accent: t("cta.accent") }}
        >
          {whatsApp && (
            <a
              href={whatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses("light", "", { arrow: true })}
            >
              {tHome("supportCta")}
              <ButtonArrow tone="dark" />
            </a>
          )}
          <Link href="/trips" className={buttonClasses("outlineLight")}>
            {tHome("seeAll")}
          </Link>
        </CtaBand>
      </main>
      <PublicFooter locale={locale} destinations={destinationsWithTrips(trips)} />
    </>
  );
}
