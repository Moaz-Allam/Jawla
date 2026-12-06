import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { LegalLinks } from "@/components/legal/legal-links";
import { LocaleSwitch } from "@/components/locale-switch";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";
import { brand } from "@/config/brand";
import { standIn } from "@/config/stand-in-media";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { cairoToday } from "@/lib/departures/time";
import type { DestinationSummary } from "@/lib/discovery/home";
import { destinationName } from "@/lib/discovery/localized";

const LINK =
  "inline-flex min-h-6 items-center rounded-control text-body text-surface underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface";
const HEAD = "font-accent text-h3 font-semibold text-surface italic rtl:not-italic";

/**
 * The reference's footer (read from the live page; it is not in the export): 400px top padding over
 * a full bleed photo (the reference plays a video) with a cloud fading in from the page and a dark
 * overlay; a 62px heading with its serif accent (the reference's newsletter heading; Leal has no
 * newsletter, so it leads to the trips); 150px under it, the logo, a 16px faint line, and
 * destination links on one side, three columns with 24px serif italic headings, dotted lines, and
 * 16px links on the other; then the copyright row.
 */
export async function PublicFooter({
  locale,
  destinations = [],
  fade = "bg",
}: {
  locale: AppLocale;
  /** Spec 0013: pages that already loaded the trips pass their destinations. */
  destinations?: readonly DestinationSummary[];
  /** The colour the photo fades from at the top: the section above it (home: the peach agencies band). */
  fade?: "bg" | "peach";
}) {
  const t = await getTranslations({ locale, namespace: "discovery.footer" });
  const tHome = await getTranslations({ locale, namespace: "discovery.home" });
  const year = cairoToday().slice(0, 4);
  const digits = (process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP ?? "").replace(/\D/g, "");
  const phone =
    digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0")
      ? { digits, display: `+${digits}` }
      : null;

  return (
    <footer className="relative isolate mt-auto flex w-full flex-col items-center overflow-hidden pt-60 text-surface md:pt-80 xl:pt-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-ink">
        <Image src={standIn.tours[2]!} alt="" fill sizes="100vw" className="object-cover" />
        <div className="absolute inset-0 bg-linear-to-b from-transparent via-ink/60 via-30% to-ink/90" />
        <span
          className={`absolute inset-x-[-100px] -top-30 h-82.5 blur-[30px] ${fade === "peach" ? "bg-peach" : "bg-bg"}`}
        />
        {/* The white cloud is clipped at the footer's top edge, which shows as a hard line over peach. */}
        {fade === "bg" && (
          <span className="absolute -top-60 start-[-150px] w-245">
            <Image
              src={standIn.clouds[0]!}
              alt=""
              width={980}
              height={637}
              className="h-auto w-full"
            />
          </span>
        )}
      </div>

      <div className="relative flex w-full max-w-[91.25rem] flex-col gap-20 px-5 md:gap-37.5 md:px-7.5">
        <div className="flex w-full max-w-140 flex-col items-start gap-5">
          <h2 className="font-display text-section font-semibold tracking-display text-surface md:text-section-md xl:text-section-xl">
            {t("ctaTitle.before")}{" "}
            <span className="font-accent italic rtl:not-italic">{t("ctaTitle.accent")}</span>{" "}
            {t("ctaTitle.after")}
          </h2>
          <Link href="/trips" className={buttonClasses("light", "", { arrow: true })}>
            {tHome("seeAll")}
            <ButtonArrow tone="dark" />
          </Link>
          <p className="text-small text-muted">{t("ctaBody")}</p>
        </div>

        <div className="flex flex-col gap-12 md:gap-20">
          <div className="flex flex-col gap-12 lg:flex-row lg:gap-5">
            <div className="flex flex-col items-start gap-7.5 lg:flex-1">
              <Logo label={brand.name[locale]} className="h-10 text-surface" />
              <p className="max-w-150 text-body text-ink-faint">{t("line")}</p>
              {destinations.length > 0 && (
                <ul className="flex max-w-80 flex-wrap gap-4">
                  {destinations.slice(0, 6).map((destination) => (
                    <li key={destination.id}>
                      <Link
                        href={`/destinations/${destination.slug}`}
                        lang={destinationName(destination, locale).lang}
                        dir="auto"
                        className="inline-flex min-h-7 items-center gap-2 text-small text-surface underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
                      >
                        <span aria-hidden="true" className="size-2 rounded-full bg-peach" />
                        {destinationName(destination, locale).text}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid gap-10 sm:grid-cols-3 sm:gap-7.5 lg:w-190">
              <nav aria-label={t("explore")} className="flex flex-col gap-5">
                <h3 className={HEAD}>{t("explore")}</h3>
                <span
                  aria-hidden="true"
                  className="h-px w-full border-t border-dotted border-surface/30"
                />
                <ul className="flex flex-col gap-4">
                  <li>
                    <Link href="/trips" className={LINK}>
                      {t("allTrips")}
                    </Link>
                  </li>
                  <li>
                    {/* Spec 0006 AC-6: phones reach the agency list from here. */}
                    <Link href="/agencies" className={LINK}>
                      {t("allAgencies")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/destinations" className={LINK}>
                      {t("allDestinations")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/about" className={LINK}>
                      {t("about")}
                    </Link>
                  </li>
                  <li>
                    <Link href="/contact" className={LINK}>
                      {t("contactPage")}
                    </Link>
                  </li>
                </ul>
              </nav>
              <div className="flex flex-col gap-5">
                <h3 className={HEAD}>{t("legal")}</h3>
                <span
                  aria-hidden="true"
                  className="h-px w-full border-t border-dotted border-surface/30"
                />
                <div className="-ms-3">
                  <LegalLinks locale={locale} tone="light" />
                </div>
              </div>
              <div className="flex flex-col gap-5">
                <h3 className={HEAD}>{t("contact")}</h3>
                <span
                  aria-hidden="true"
                  className="h-px w-full border-t border-dotted border-surface/30"
                />
                <div className="flex flex-col gap-5 text-body">
                  <p className="text-surface">{t("location")}</p>
                  {phone ? (
                    <p dir="ltr">
                      <a
                        href={`tel:+${phone.digits}`}
                        className="text-surface underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
                      >
                        {t("phone", { number: phone.display })}
                      </a>
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-5 py-7.5">
            <p className="text-body text-ink-faint">
              {t("rights", { year, brand: brand.name[locale] })}
            </p>
            <LocaleSwitch className="rounded-pill border border-surface/30 text-surface focus-visible:outline-surface" />
          </div>
        </div>
      </div>
    </footer>
  );
}
