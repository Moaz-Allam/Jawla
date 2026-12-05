import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DisplayHeading, Eyebrow } from "@/components/public/display-heading";
import { PublicFooter } from "@/components/public/public-footer";
import { PublicHeader } from "@/components/public/public-header";
import { PageHero } from "@/components/public/story-sections";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { ChatIcon, ChevronDownIcon, MailIcon, PinIcon } from "@/components/ui/icons";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { standIn } from "@/config/stand-in-media";
import { routing } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";
import { pageMetadata } from "@/lib/discovery/seo";
import { formatNumber } from "@/lib/trips/format";

type Props = { params: Promise<{ locale: string }> };

// Spec 0013: Contact, the reference's Contact page with Leal's real channels: WhatsApp support (our
// number only, never an agency's; brief §22), where we are, and booking access through the emailed
// link (rule 9). No contact form (owner, 2026-11-30: a stored form is a new feature). The answers
// come from platform settings and the existing policy wording.

const SECTION = "mx-auto w-full max-w-page px-4 lg:px-8";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: "contact" });
  return pageMetadata({
    locale,
    brandName: brand.name[locale],
    title: t("metaTitle", { brand: brand.name[locale] }),
    description: t("metaDescription", { brand: brand.name[locale] }),
    path: "/contact",
    search: "",
    indexable: true,
    ogImage: null,
  });
}

export default async function ContactPage({ params }: Props) {
  await connection();
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "contact" });
  const tHome = await getTranslations({ locale, namespace: "discovery.home" });
  const tFooter = await getTranslations({ locale, namespace: "discovery.footer" });
  const b = { brand: brand.name[locale] };
  const whatsApp = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    tHome("supportMessage", b),
  );
  const hours = formatNumber(platform.freeCancellationHoursBeforeDeparture, locale);
  const faqs = [
    {
      q: t("q1"),
      a: t("a1", {
        minutes: formatNumber(platform.holdTtlMinutes, locale),
      }),
    },
    { q: t("q2"), a: t("a2") },
    { q: t("q3"), a: t("a3") },
    { q: t("q4"), a: tHome("facts.cancelBody", { hours }) },
    { q: t("q5"), a: t("a5", b) },
    { q: t("q6"), a: t("a6") },
  ];

  return (
    <>
      <PublicHeader locale={locale} overlay />
      <main className="relative flex flex-1 flex-col">
        <PageHero
          id="contact-title"
          eyebrow={t("eyebrow")}
          imageSrc={standIn.tours[0]!}
          intro={t("intro", b)}
          parts={{ before: t("title.before"), accent: t("title.accent") }}
        >
          {whatsApp && (
            <a
              href={whatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses("light", "mt-2", { arrow: true })}
            >
              {tHome("supportCta")}
              <ButtonArrow tone="dark" />
            </a>
          )}
        </PageHero>

        <section aria-label={t("eyebrow")} data-fade className={`${SECTION} py-16 lg:py-25`}>
          <ul className="grid gap-4 md:grid-cols-3 lg:gap-6">
            {/* Spec 0013 round 4, AC-20: the WhatsApp card only with a real number. */}
            {whatsApp && (
              <li className="flex flex-col gap-4 rounded-card bg-butter p-8">
                <span className="grid size-12 place-items-center rounded-full bg-surface">
                  <ChatIcon className="size-6 text-ink" />
                </span>
                <h2 className="font-display text-h3 font-semibold text-ink md:text-h3-md">
                  {t("whatsappTitle")}
                </h2>
                <p className="text-body text-ink-muted">{t("whatsappBody")}</p>
                <a
                  href={whatsApp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClasses("dark", "mt-auto self-start", { arrow: true })}
                >
                  {tHome("supportCta")}
                  <ButtonArrow />
                </a>
              </li>
            )}
            <li className="flex flex-col gap-4 rounded-card bg-peach p-8">
              <span className="grid size-12 place-items-center rounded-full bg-surface">
                <PinIcon className="size-6 text-ink" />
              </span>
              <h2 className="font-display text-h3 font-semibold text-ink md:text-h3-md">
                {t("whereTitle")}
              </h2>
              <p className="text-body text-ink-muted">{tFooter("location")}</p>
            </li>
            <li className="flex flex-col gap-4 rounded-card bg-sky p-8">
              <span className="grid size-12 place-items-center rounded-full bg-surface">
                <MailIcon className="size-6 text-ink" />
              </span>
              <h2 className="font-display text-h3 font-semibold text-ink md:text-h3-md">
                {t("bookingTitle")}
              </h2>
              <p className="text-body text-ink-muted">{t("bookingBody")}</p>
            </li>
          </ul>
        </section>

        <section
          aria-labelledby="contact-faq"
          data-fade
          className={`${SECTION} grid gap-10 pb-16 lg:grid-cols-[2fr_3fr] lg:pb-25`}
        >
          <div className="flex flex-col items-start gap-4">
            <Eyebrow>{t("faqEyebrow")}</Eyebrow>
            <DisplayHeading
              id="contact-faq"
              parts={{ before: t("faq.before"), accent: t("faq.accent") }}
            />
          </div>
          <div className="flex flex-col gap-3">
            {faqs.map((faq, index) => (
              <details
                key={faq.q}
                open={index === 0}
                className="group rounded-card bg-muted px-6 open:bg-butter"
              >
                <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 rounded-card text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <span>
                    {formatNumber(index + 1, locale)}. {faq.q}
                  </span>
                  <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-6 text-body text-ink-muted">{faq.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <PublicFooter locale={locale} />
    </>
  );
}
