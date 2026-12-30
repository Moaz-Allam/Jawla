import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OfferForm } from "@/components/custom-trips/offer-form";
import { OfferView } from "@/components/custom-trips/offer-view";
import { Names, RequestFacts } from "@/components/custom-trips/request-facts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ChevronStartIcon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { brand } from "@/config/brand";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { withdrawOffer } from "@/lib/custom-trips/offer-actions";
import { offerAnswers, offerRules } from "@/lib/custom-trips/offer-rules";
import {
  type AgencyBooked,
  type CustomOffer,
  loadAgencyBookedTrip,
  loadAgencyRequest,
} from "@/lib/custom-trips/queries";
import { formatDepartureDateTime } from "@/lib/departures/time";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { bookingStatusKey, bookingStatusTone } from "@/lib/portal/labels";
import { parseUuid } from "@/lib/portal/params";
import { requirePortalPage } from "@/lib/portal/session";
import { createClient } from "@/lib/supabase/server";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { offered } from "@/lib/trips/standard/questions";
import { tripFormMessages } from "@/lib/trips/standard/words";

type Props = { params: Promise<{ locale: AppLocale; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  return { title: `${t("customTrips.offerTitle")} · ${t("metaTitle")} · ${brand.name[locale]}` };
}

// Spec 0033 AC-8 to AC-11: one request this agency received, beside the agency's own offer for it; once a
// traveler booked that offer, the whole trip as they booked it (AC-18), also while the feature is off (AC-25).
// A 404 for any other request, and for a closed one (the database functions decide).
export default async function PortalOfferPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const staff = await requirePortalPage(locale);
  const requestId = parseUuid(id);
  const found = requestId ? await loadAgencyRequest(requestId, locale) : null;
  if (!found) {
    const booked = requestId ? await loadAgencyBookedTrip(requestId, locale) : null;
    if (!booked) notFound();
    return <BookedTrip {...booked} locale={locale} />;
  }
  const { request, offer } = found;

  const supabase = await createClient();
  const [t, tTrips, tPortal, { options }, messages, payout] = await Promise.all([
    getTranslations({ locale, namespace: "portal.customTrips" }),
    getTranslations({ locale, namespace: "customTrips" }),
    getTranslations({ locale, namespace: "portal" }),
    loadTripOptions(supabase),
    tripFormMessages(locale),
    staff.agency ? payoutDetailsOf(supabase, staff.agency.id) : null,
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <BackLink label={t("back")} />
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("offerTitle")}</h1>
      </div>

      <section
        aria-labelledby="offer-request"
        className="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-card md:p-6"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="offer-request" className="text-h2 font-bold text-ink">
            {request.places.length > 0 ? (
              <Names items={request.places} />
            ) : (
              tTrips("facts.anyPlace")
            )}
          </h2>
          <p className="text-small text-ink-muted">
            {t("closes")}{" "}
            <time dateTime={request.closesAt} className="font-semibold text-ink">
              {formatDepartureDateTime(request.closesAt, locale)}
            </time>{" "}
            ({tPortal("egyptTime")})
          </p>
        </div>
        <RequestFacts request={request} locale={locale} budgetInEgp />
        <p className="text-small text-ink-muted">{t("fixed")}</p>
      </section>

      <OfferForm
        requestId={request.id}
        messages={messages}
        options={{ ...offered(options, offer?.live ?? null), offer: offerRules(request) }}
        answers={offerAnswers(request, offer?.draft ?? {})}
        version={offer?.draftVersion ?? null}
        live={offer?.live ?? null}
        photos={offer?.photos ?? []}
        payoutReady={payout !== null}
      />

      {offer && (
        <div>
          <ConfirmDialog
            destructive
            triggerLabel={t(offer.sent ? "withdraw" : "discard")}
            title={t(offer.sent ? "withdrawTitle" : "discardTitle")}
            confirmLabel={t(offer.sent ? "withdraw" : "discard")}
            cancelLabel={t("keep")}
            action={withdrawOffer}
            fields={{ offerId: offer.id, locale }}
            errorText={t("withdrawFailed")}
            errorTexts={{ offer_in_checkout: t("inCheckout") }}
          >
            <p>{t(offer.sent ? "withdrawBody" : "discardBody")}</p>
          </ConfirmDialog>
        </div>
      )}
    </div>
  );
}

function BackLink({ label }: { label: string }) {
  return (
    <Link
      href="/portal/custom-trips"
      className="inline-flex min-h-11 items-center gap-1 self-start rounded-control text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <ChevronStartIcon className="size-4" />
      {label}
    </Link>
  );
}

/** AC-18: what this agency has to run. Who is coming is on the bookings page, inside its contact window. */
async function BookedTrip({
  booked,
  trip,
  locale,
}: {
  booked: AgencyBooked;
  trip: CustomOffer;
  locale: AppLocale;
}) {
  const t = await getTranslations({ locale, namespace: "portal" });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <BackLink label={t("customTrips.back")} />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h1 font-bold text-primary md:text-h1-lg">
            {t("customTrips.bookedTitle")}
          </h1>
          <StatusBadge tone={bookingStatusTone(booked.status)}>
            {t(`bookings.status.${bookingStatusKey(booked.status)}`, { brand: brand.name[locale] })}
          </StatusBadge>
        </div>
        <p className="text-body text-ink">
          <Link
            href={`/portal/bookings?ref=${booked.reference}`}
            className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("customTrips.bookedLink", { reference: `\u2066${booked.reference}\u2069` })}
          </Link>
        </p>
        <p className="text-small text-ink-muted">
          {formatDepartureDateTime(booked.departsAt, locale)} ({t("egyptTime")})
        </p>
      </div>
      <div className="rounded-card bg-surface pt-5 shadow-card">
        <OfferView offer={trip} locale={locale} />
      </div>
    </div>
  );
}
