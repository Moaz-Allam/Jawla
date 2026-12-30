import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";
import { OfferPanel } from "@/components/custom-trips/offer-panel";
import { OfferView } from "@/components/custom-trips/offer-view";
import { RequestFacts } from "@/components/custom-trips/request-facts";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { adminCustomRequest, type AdminRequestAgency } from "@/lib/custom-trips/admin-queries";
import { formatTripDate } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import { RemoveForm } from "../remove-form";
import { REQUEST_TONES } from "../tones";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.customTrips" });
  return { title: t("requestTitle") };
}

// Spec 0033 AC-24: one request with what it asks, the agencies that got it, and their offers, each opened as
// its traveler reads it (`?offer=<id>`). An open request, or one offer on it, can be removed with a reason.
export default async function AdminCustomTripPage({ params, searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const found = await adminCustomRequest(await createClient(), id.data);
  if (!found) notFound();
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.customTrips" });
  const { request, agencies, status } = found;
  const path = `/admin/custom-trips/${request.id}`;
  const opened = (await searchParams).offer;
  const offer = agencies.find((agency) => agency.offer && agency.offerId === opened)?.offer;
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/admin/custom-trips"
          className="inline-flex min-h-11 w-fit items-center text-small font-semibold text-primary underline-offset-4 hover:underline"
        >
          {t("back")}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("requestTitle")}</h1>
          <StatusBadge tone={REQUEST_TONES[status]}>{t(`status.${status}`)}</StatusBadge>
        </div>
        <p className="text-small text-ink-muted">
          {t("sentAt", { when: formatCairo(found.createdAt) })}
          {" · "}
          {found.closedAt
            ? t("closedAt", { when: formatCairo(found.closedAt) })
            : t("closesAt", { when: formatCairo(request.closesAt) })}
        </p>
        <p data-ph-mask className="ph-no-capture text-body text-ink">
          {t("columns.customer")}:{" "}
          <span className="font-semibold break-all">
            {found.customerEmail ?? t("accountDeleted")}
          </span>
        </p>
        {found.bookingReference && (
          <Link
            href={`/admin/bookings/${found.bookingReference}`}
            className="inline-flex min-h-11 w-fit items-center font-semibold text-primary underline underline-offset-4"
          >
            {t("booking", { reference: found.bookingReference })}
          </Link>
        )}
      </div>

      <section aria-labelledby="custom-trip-asked" className={`${card} flex flex-col gap-4`}>
        <h2 id="custom-trip-asked" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("asked")}
        </h2>
        <RequestFacts request={request} locale="en" />
        {status === "OPEN" && <RemoveForm id={request.id} target="request" />}
      </section>

      <section aria-labelledby="custom-trip-agencies" className={`${card} flex flex-col gap-2`}>
        <h2 id="custom-trip-agencies" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("agencies")}
        </h2>
        <ul className="divide-y divide-ink-muted/15">
          {agencies.map((agency) => (
            <li key={agency.id} className="flex flex-col gap-3 py-4">
              <div>
                <Link
                  href={`/admin/agencies/${agency.id}`}
                  dir="auto"
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {agency.name}
                </Link>
                <p className="text-small text-ink-muted">
                  {agency.emailedAt
                    ? t("emailedAt", { when: formatCairo(agency.emailedAt) })
                    : t("notEmailed")}
                </p>
              </div>
              <Answer agency={agency} path={path} open={status === "OPEN"} />
            </li>
          ))}
        </ul>
      </section>

      {offer && (
        <OfferPanel
          key={offer.id}
          title={offer.page.title}
          closeLabel={t("closeOffer")}
          closeHref={path}
        >
          <OfferView offer={offer} locale="en" />
        </OfferPanel>
      )}
    </div>
  );
}

/** What one agency did with the request. */
async function Answer({
  agency,
  path,
  open,
}: {
  agency: AdminRequestAgency;
  path: string;
  open: boolean;
}) {
  const t = await getTranslations({ locale: "en", namespace: "admin.ops.customTrips" });
  const { offer, offerId, outcome, drafting } = agency;
  if (!offerId) {
    return (
      <p className="text-body text-ink">
        {t(outcome ? `outcomes.${outcome}` : drafting ? "draft" : "noOffer")}
      </p>
    );
  }
  return (
    <>
      {offer ? (
        <p className="text-body text-ink">
          <Link
            href={`${path}?offer=${offer.id}`}
            scroll={false}
            className="font-semibold text-primary underline underline-offset-4"
          >
            {offer.page.title}
          </Link>
          <span className="block text-small text-ink-muted">
            {formatEgp(offer.totalPiasters, "en")} · {formatTripDate(offer.date, "en")}
            {offer.version > 1 && <> · {t("changedTimes", { count: offer.version - 1 })}</>}
          </span>
        </p>
      ) : (
        <p className="text-body text-ink">{t("hidden")}</p>
      )}
      {open && <RemoveForm id={offerId} target="offer" name={agency.name} />}
    </>
  );
}
