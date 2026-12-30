import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OfferPanel } from "@/components/custom-trips/offer-panel";
import { OfferView } from "@/components/custom-trips/offer-view";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { CAIRO_TIME_ZONE, formatCairo } from "@/lib/admin/audit-format";
import { bookingRequests } from "@/lib/admin/cancellation-requests";
import { bookingTimeline } from "@/lib/admin/timeline";
import { bookingDetail, type SettlementView } from "@/lib/admin/operations-queries";
import { requireStaffPage } from "@/lib/auth/session";
import {
  confirmingPayment,
  freeCancellationDeadline,
  isCancellable,
  isFreeCancellationOpen,
} from "@/lib/bookings/cancellation";
import { REFERENCE_PATTERN } from "@/lib/bookings/schemas";
import { holdEndedWithoutPayment } from "@/lib/bookings/status";
import { loadBookedTrip } from "@/lib/custom-trips/booked";
import { formatDepartureDateTime, formatLocalDate } from "@/lib/departures/time";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import {
  BOOKING_STATUS_TONES,
  money,
  PaymentsList,
  reasonText,
  RefundsList,
} from "../../booking-money";
import { PayoutBlock } from "@/components/payouts/admin-payout";
import { payoutDetailsOf } from "@/lib/payouts/queries";
import { SettlementActionForm } from "../../settlement-action-form";
import { CancelPanel } from "./cancel-panel";
import { DeclineRequestForm } from "./decline-request-form";
import { AdminReviewCard } from "../../reviews/admin-review-card";
import { logger } from "@/lib/observability/logger";
import { adminReviews } from "@/lib/reviews/queries";
import { NoteForm } from "./note-form";

type Props = {
  params: Promise<{ reference: string }>;
  searchParams: Promise<{ trip?: string | string[] }>;
};

const REQUEST_TONES = {
  PENDING: "warning",
  APPROVED: "success",
  DECLINED: "neutral",
  CLOSED: "neutral",
} as const;

const PII = { "data-ph-mask": true, className: "ph-no-capture" } as const;
const countryNames = new Intl.DisplayNames(["en"], { type: "region", fallback: "code" });

/** Today in Cairo, YYYY-MM-DD (the latest payout date). */
function cairoToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: CAIRO_TIME_ZONE }).format(new Date());
}

/** The settlement moves an admin may make now (AC-8): the database refuses anything else anyway. */
function settlementActions(settlement: SettlementView) {
  if (settlement.status === "SETTLED") return [];
  if (settlement.bookingRefundedAt) {
    return settlement.status === "HELD" ? [] : (["hold"] as const);
  }
  switch (settlement.status) {
    case "NOT_ELIGIBLE":
      return ["hold"] as const;
    case "ELIGIBLE":
      return ["process", "settle", "hold"] as const;
    case "PROCESSING":
      return ["settle", "hold"] as const;
    case "HELD":
      return ["release"] as const;
    default:
      return [];
  }
}

// Spec 0009 AC-3, AC-8 to AC-11: one booking with its snapshot, contacts (masked from recording),
// payments and refunds, settlement, notes, the tourist's cancellation requests (spec 0019 AC-14), and
// the cancel panel. Admin and tourist text renders escaped (rule 11).
export default async function AdminBookingPage({ params, searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const reference = (await params).reference.toUpperCase();
  if (!REFERENCE_PATTERN.test(reference)) notFound();
  const supabase = await createClient();
  const booking = await bookingDetail(supabase, reference);
  if (!booking) notFound();
  // Spec 0019 AC-14: the tourist's cancellation requests, newest first.
  const requests = await bookingRequests(supabase, booking.id);
  // Spec 0028: a failed read leaves "pay to" out; cancelling and refunding happen on this page.
  const payTo = booking.settlement
    ? await payoutDetailsOf(supabase, booking.agency.id).catch((error: unknown) => {
        logger.warn("admin.booking_payout_read_failed", {
          reference,
          error: error instanceof Error ? error.message : "unknown",
        });
        return undefined;
      })
    : null;
  // Spec 0022 AC-11: the booking's review, if any (hidden too). A failed read leaves the section
  // out: cancelling and refunding happen on this page.
  const review = await adminReviews(supabase, {
    filter: "all",
    bookingId: booking.id,
    limit: 1,
    offset: 0,
  })
    .then((result) => result.rows[0])
    .catch((error: unknown) => {
      logger.warn("admin.booking_review_read_failed", {
        reference,
        error: error instanceof Error ? error.message : "unknown",
      });
      return undefined;
    });
  // Spec 0033 AC-18: the whole custom trip as its traveler booked it, over the page (`?trip=1`).
  const customTrip =
    booking.trip.custom && (await searchParams).trip === "1"
      ? await loadBookedTrip(booking.id, "en")
      : null;
  const openRequest = requests.find((request) => request.status === "PENDING") ?? null;
  const deadline = freeCancellationDeadline(booking.departsAt, booking.freeCancellationHours);

  const t = await getTranslations({ locale: "en", namespace: "admin.ops.detail" });
  const tSettlement = await getTranslations({ locale: "en", namespace: "admin.ops.settlement" });
  const tNotes = await getTranslations({ locale: "en", namespace: "admin.ops.notes" });
  const tCancel = await getTranslations({ locale: "en", namespace: "admin.ops.cancel" });
  const tRequests = await getTranslations({ locale: "en", namespace: "admin.ops.requests" });
  const tDeparture = await getTranslations({ locale: "en", namespace: "admin.departure" });
  const tTimeline = await getTranslations({ locale: "en", namespace: "admin.ops.timeline" });
  const timeline = bookingTimeline({
    createdAt: booking.createdAt,
    confirmedAt: booking.confirmedAt,
    cancelledAt: booking.cancelledAt,
    cancelledBy: booking.cancelledBy,
    departsAt: booking.departsAt,
    payments: booking.payments,
    refunds: booking.refunds,
    requests,
    settlement: booking.settlement,
  });
  const timelineDetail = (kind: string, detail: string | undefined): string | null => {
    if (!detail) return null;
    if (kind === "paymentFailed") {
      return tDeparture.has(`bookings.failureReasons.${detail}`)
        ? tDeparture(`bookings.failureReasons.${detail}` as Parameters<typeof tDeparture>[0])
        : detail;
    }
    if (kind === "requestDecided" && tTimeline.has(`requestStatus.${detail}`)) {
      return tTimeline(`requestStatus.${detail}` as Parameters<typeof tTimeline>[0]);
    }
    if (kind === "cancelled" && tTimeline.has(`cancelledBy.${detail}`)) {
      return tTimeline(`cancelledBy.${detail}` as Parameters<typeof tTimeline>[0]);
    }
    return null;
  };

  // AC-2: "Expired" exactly as the list and the database say it (a hold past its time with no open
  // payment), never the plain hold time.
  const latestPayment = booking.payments.at(-1);
  const status = holdEndedWithoutPayment(
    booking.status,
    booking.holdExpiresAt,
    latestPayment
      ? { status: latestPayment.status, createdAt: latestPayment.createdAt }
      : undefined,
  )
    ? "EXPIRED"
    : booking.status;
  const confirming = confirmingPayment(booking.payments);
  const refundedOutside =
    booking.status === "CONFIRMED" &&
    confirming !== null &&
    (confirming.status === "REFUND_PENDING" || confirming.status === "REFUNDED");
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";
  const cardTitle = "mb-4 text-h2 font-bold text-ink md:text-h2-lg";
  const row =
    "flex flex-wrap justify-between gap-x-4 gap-y-1 border-b border-ink-muted/10 py-2 last:border-b-0";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/bookings"
          className="text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <span aria-hidden="true" className="inline-block rtl:rotate-180">
            ←
          </span>{" "}
          {t("back")}
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{booking.reference}</h1>
          <StatusBadge tone={BOOKING_STATUS_TONES[status]}>
            {tDeparture(`bookings.statuses.${status}`)}
          </StatusBadge>
        </div>
        <ul className="mt-2 flex flex-col gap-1 text-small text-ink-muted">
          <li>{t("created", { date: formatCairo(booking.createdAt) })}</li>
          {booking.confirmedAt && (
            <li>{t("confirmed", { date: formatCairo(booking.confirmedAt) })}</li>
          )}
          {booking.cancelledAt && booking.cancelledBy && (
            <li>
              {t("cancelled", {
                date: formatCairo(booking.cancelledAt),
                by: t(
                  `cancelledBy.${booking.cancelledBy as "customer" | "agency" | "admin" | "system"}`,
                ),
              })}
              {booking.cancelActor && <> · {t("actingAdmin", { name: booking.cancelActor })}</>}
            </li>
          )}
          {booking.cancellationReason && (
            <li lang="en" dir="auto">
              {t("reason", { reason: reasonText(booking.cancellationReason, tDeparture) })}
            </li>
          )}
        </ul>
        {refundedOutside && (
          <p
            role="alert"
            className="mt-3 rounded-control bg-accent/15 px-4 py-3 text-body font-semibold text-ink"
          >
            {t("outsideRefund")}
          </p>
        )}
        <Link
          href={{ pathname: "/admin/audit", query: { booking: booking.reference } }}
          className="mt-3 inline-flex min-h-11 items-center text-small font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {t("auditLink")}
        </Link>
      </div>

      {/* Admin dashboard plan: what happened to this booking, in order. */}
      <section aria-labelledby="booking-timeline" className={card}>
        <h2 id="booking-timeline" className={cardTitle}>
          {tTimeline("title")}
        </h2>
        <ol className="flex flex-col">
          {timeline.map((event, index) => {
            const detail = timelineDetail(event.kind, event.detail);
            return (
              <li
                key={`${event.kind}-${index}`}
                className="relative flex flex-wrap gap-x-4 gap-y-0.5 border-s-2 border-ink-muted/20 py-2 ps-5"
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-3.5 -start-[7px] size-3 rounded-full border-2 border-surface ${
                    event.upcoming ? "bg-ink-muted/40" : "bg-primary"
                  }`}
                />
                <span className="w-48 shrink-0 text-small whitespace-nowrap text-ink-muted tabular-nums">
                  {event.at.length === 10 ? formatLocalDate(event.at) : formatCairo(event.at)}
                </span>
                <span className={`text-body ${event.upcoming ? "text-ink-muted" : "text-ink"}`}>
                  {tTimeline(`kinds.${event.kind}`)}
                  {detail && <span className="text-ink-muted">, {detail}</span>}
                  {event.upcoming && (
                    <span className="text-ink-muted"> ({tTimeline("upcoming")})</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="booking-trip" className={card}>
          <h2 id="booking-trip" className={cardTitle}>
            {t("tripTitle")}
          </h2>
          <dl className="text-body">
            <div className={row}>
              <dt className="text-ink-muted">{t("tripTitle")}</dt>
              <dd lang="en" dir="auto">
                <Link
                  href={
                    booking.trip.custom
                      ? `/admin/bookings/${booking.reference}?trip=1`
                      : `/admin/trips/${booking.trip.id}`
                  }
                  scroll={!booking.trip.custom}
                  className="font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {booking.trip.title}
                </Link>
                {booking.trip.custom && (
                  <span className="block text-small text-ink-muted">{t("customTrip")}</span>
                )}
              </dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("agency")}</dt>
              <dd dir="auto">{booking.agency.name}</dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("departure")}</dt>
              <dd>
                {booking.trip.custom ? (
                  formatDepartureDateTime(booking.departsAt)
                ) : (
                  <Link
                    href={`/admin/trips/${booking.trip.id}/departures/${booking.departureId}`}
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    {formatDepartureDateTime(booking.departsAt)}
                  </Link>
                )}
              </dd>
            </div>
          </dl>
          <h3 className="mt-6 mb-2 text-body font-bold text-ink">{t("pricesTitle")}</h3>
          <dl className="text-body">
            {booking.groupPricePiasters !== null && (
              <div className={row}>
                <dt className="text-ink-muted">
                  {t("group", { adults: booking.adults, children: booking.children })}
                </dt>
                <dd>{formatEgp(booking.groupPricePiasters, "en")}</dd>
              </div>
            )}
            {booking.adultPricePiasters !== null && (
              <div className={row}>
                <dt className="text-ink-muted">
                  {t("adults", {
                    count: booking.adults,
                    price: formatEgp(booking.adultPricePiasters, "en"),
                  })}
                </dt>
                <dd>{formatEgp(booking.adults * booking.adultPricePiasters, "en")}</dd>
              </div>
            )}
            {booking.children > 0 && booking.childPricePiasters !== null && (
              <div className={row}>
                <dt className="text-ink-muted">
                  {t("children", {
                    count: booking.children,
                    price: formatEgp(booking.childPricePiasters, "en"),
                  })}
                </dt>
                <dd>{formatEgp(booking.children * booking.childPricePiasters, "en")}</dd>
              </div>
            )}
            {booking.promo && (
              <div className={row}>
                <dt className="text-ink-muted">
                  {t("promo", { percent: booking.promo.percent })}{" "}
                  <Link
                    href={`/admin/promo-codes/${booking.promo.id}`}
                    className="font-semibold text-primary underline underline-offset-4"
                  >
                    {booking.promo.code}
                  </Link>
                </dt>
                <dd>−{formatEgp(booking.promo.discountPiasters, "en")}</dd>
              </div>
            )}
            <div className={row}>
              <dt className="font-semibold">{t(booking.promo ? "totalPaid" : "total")}</dt>
              <dd className="font-semibold">{formatEgp(booking.totalPiasters, "en")}</dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("commission")}</dt>
              <dd>
                {t("commissionValue", {
                  percent: booking.commissionBps / 100,
                  amount: formatEgp(
                    Math.floor(
                      ((booking.totalPiasters + (booking.promo?.discountPiasters ?? 0)) *
                        booking.commissionBps) /
                        10000,
                    ),
                    "en",
                  ),
                })}
              </dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("fees")}</dt>
              <dd className="flex flex-col items-end gap-1">
                {booking.mandatoryFees.length === 0
                  ? t("noFees")
                  : booking.mandatoryFees.map((fee) => (
                      <span key={fee.label} lang="en" dir="auto">
                        {t(`feePer.${fee.per === "booking" ? "booking" : "person"}`, {
                          label: fee.label,
                          amount: formatEgp(fee.amountPiasters, "en"),
                        })}
                      </span>
                    ))}
              </dd>
            </div>
          </dl>
        </section>

        <section aria-labelledby="booking-contact" className={card}>
          <h2 id="booking-contact" className={cardTitle}>
            {t("contactTitle")}
          </h2>
          <dl className="text-body">
            <div className={row}>
              <dt className="text-ink-muted">{t("email")}</dt>
              <dd {...PII}>{booking.detailsErased ? t("erased") : (booking.email ?? "—")}</dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("phone")}</dt>
              <dd {...PII} dir="ltr">
                {booking.detailsErased ? t("erased") : (booking.phone ?? "—")}
              </dd>
            </div>
            <div className={row}>
              <dt className="text-ink-muted">{t("nationality")}</dt>
              <dd {...PII}>
                {booking.detailsErased
                  ? t("erased")
                  : booking.nationality
                    ? countryNames.of(booking.nationality)
                    : "—"}
              </dd>
            </div>
          </dl>
          <h3 className="mt-6 mb-2 text-body font-bold text-ink">{t("travelers")}</h3>
          {booking.detailsErased || booking.travelers.length === 0 ? (
            <p className="text-body text-ink-muted">{booking.detailsErased ? t("erased") : "—"}</p>
          ) : (
            <ol data-ph-mask className="ph-no-capture flex flex-col gap-1 text-body">
              {booking.travelers.map((traveler) => (
                <li key={traveler.position} dir="auto">
                  {traveler.name}
                  {traveler.position === 1 && (
                    <span className="text-ink-muted"> ({t("lead")})</span>
                  )}
                  {traveler.type === "child" && (
                    <span className="text-ink-muted"> ({t("child")})</span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section aria-labelledby="booking-money" className={card}>
        <h2 id="booking-money" className={cardTitle}>
          {t("moneyTitle")}
        </h2>
        <div className="grid gap-6 sm:grid-cols-2">
          <div>
            <h3 className="mb-2 text-body font-bold text-ink">{t("payments")}</h3>
            <PaymentsList payments={booking.payments} t={tDeparture} />
          </div>
          <div>
            <h3 className="mb-2 text-body font-bold text-ink">{t("refunds")}</h3>
            <RefundsList refunds={booking.refunds} t={tDeparture} />
          </div>
        </div>
      </section>

      <section aria-labelledby="booking-settlement" className={card}>
        <h2 id="booking-settlement" className={cardTitle}>
          {tSettlement("title")}
        </h2>
        {!booking.settlement ? (
          <p className="text-body text-ink-muted">{tSettlement("none")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <StatusBadge
                tone={
                  booking.settlement.status === "HELD"
                    ? "warning"
                    : booking.settlement.status === "SETTLED"
                      ? "success"
                      : "neutral"
                }
              >
                {tSettlement(`statuses.${booking.settlement.status as "HELD"}`)}
              </StatusBadge>
              {booking.settlement.bookingRefundedAt &&
                (booking.settlement.status === "PROCESSING" ||
                  booking.settlement.status === "SETTLED") && (
                  <span className="text-small font-semibold text-danger">
                    {tSettlement("refundedAfterPayout")}
                  </span>
                )}
            </div>
            <dl className="text-body">
              <div className={row}>
                <dt className="text-ink-muted">{tSettlement("gross")}</dt>
                <dd>{formatEgp(booking.settlement.grossPiasters, "en")}</dd>
              </div>
              <div className={row}>
                <dt className="text-ink-muted">{tSettlement("commission")}</dt>
                <dd>{formatEgp(booking.settlement.commissionPiasters, "en")}</dd>
              </div>
              <div className={row}>
                <dt className="font-semibold">{tSettlement("amount")}</dt>
                <dd className="font-semibold">
                  {formatEgp(booking.settlement.amountPiasters, "en")}
                </dd>
              </div>
            </dl>
            <p className="text-small text-ink-muted">
              {tSettlement("eligible", { date: formatCairo(booking.settlement.eligibleAt) })}
            </p>
            {booking.settlement.holdReason && (
              <p className="text-small text-ink" lang="en" dir="auto">
                {tSettlement("holdReason", { reason: booking.settlement.holdReason })}
              </p>
            )}
            {booking.settlement.payoutReference && booking.settlement.paidOn && (
              <p className="text-small text-ink">
                {tSettlement("payout", {
                  date: booking.settlement.paidOn,
                  reference: booking.settlement.payoutReference,
                })}
              </p>
            )}
            {/* Spec 0028: where to pay, right above the buttons that record the payout. */}
            {booking.settlement.status !== "SETTLED" && payTo !== undefined && (
              <div className="rounded-control bg-bg p-4">
                <h3 className="mb-3 text-body font-bold text-ink">
                  {tSettlement("payTo", { agency: booking.agency.name })}
                </h3>
                <PayoutBlock details={payTo} />
              </div>
            )}
            {/* Always mounted, so the result stays after a final action leaves none to offer. */}
            <SettlementActionForm
              formId={`settlement-${booking.settlement.id}`}
              ids={[booking.settlement.id]}
              actions={settlementActions(booking.settlement)}
              today={cairoToday()}
              empty={settlementActions(booking.settlement).length === 0}
            />
          </div>
        )}
      </section>

      <section aria-labelledby="booking-notes" className={card}>
        <h2 id="booking-notes" className={cardTitle}>
          {tNotes("title")}
        </h2>
        <p className="mb-4 text-small text-ink-muted">{tNotes("intro")}</p>
        <NoteForm bookingId={booking.id} />
        {booking.notes.length === 0 ? (
          <p className="mt-4 text-body text-ink-muted">{tNotes("empty")}</p>
        ) : (
          <ol className="mt-4 flex flex-col gap-3">
            {booking.notes.map((note) => (
              <li key={note.id} className="rounded-control bg-bg px-4 py-3">
                <p className="text-body whitespace-pre-line text-ink" dir="auto">
                  {note.body}
                </p>
                <p className="mt-1 text-small text-ink-muted">
                  {tNotes("by", {
                    author: note.author ?? tNotes("former"),
                    date: formatCairo(note.createdAt),
                  })}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {review && (
        <section aria-labelledby="booking-review" className={card}>
          <h2 id="booking-review" className={cardTitle}>
            {t("review")}
          </h2>
          <AdminReviewCard review={review} showBooking={false} />
        </section>
      )}

      {requests.length > 0 && (
        <section aria-labelledby="booking-requests" className={card}>
          <h2 id="booking-requests" className={cardTitle}>
            {tRequests("title")}
          </h2>
          <ol className="flex flex-col gap-4">
            {requests.map((request) => {
              const askedInTime = Date.parse(request.createdAt) < deadline.getTime();
              return (
                <li
                  key={request.id}
                  className="flex flex-col gap-3 rounded-control bg-bg px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <StatusBadge tone={REQUEST_TONES[request.status]}>
                      {tRequests(`statuses.${request.status}`)}
                    </StatusBadge>
                    <span className="text-small text-ink-muted">
                      {tRequests("requestedAt", { date: formatCairo(request.createdAt) })} ·{" "}
                      {tRequests(`via.${request.via}`)}
                      {request.decidedAt && (
                        <> · {tRequests("decidedAt", { date: formatCairo(request.decidedAt) })}</>
                      )}
                    </span>
                  </div>
                  <div>
                    <p className="text-small font-semibold text-ink">{tRequests("reason")}</p>
                    <p className="text-body whitespace-pre-line text-ink" dir="auto">
                      {request.reason}
                    </p>
                  </div>
                  {request.declineNote && (
                    <div>
                      <p className="text-small font-semibold text-ink">
                        {tRequests("declineNote")}
                      </p>
                      <p className="text-body whitespace-pre-line text-ink" dir="auto">
                        {request.declineNote}
                      </p>
                    </div>
                  )}
                  {request.status === "PENDING" && (
                    <>
                      <p className="text-small text-ink-muted">{tRequests("confirmHint")}</p>
                      {request.via === "link" && (
                        <p className="rounded-control bg-surface px-3 py-2 text-small font-semibold text-ink">
                          {tRequests("linkCaution")}
                        </p>
                      )}
                      {askedInTime && !isFreeCancellationOpen(deadline) && (
                        <p className="rounded-control bg-surface px-3 py-2 text-small font-semibold text-ink">
                          {tRequests("inTimeNote", {
                            deadline: formatCairo(deadline.toISOString()),
                          })}
                        </p>
                      )}
                      <DeclineRequestForm requestId={request.id} />
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section aria-labelledby="booking-cancel" className={card}>
        <h2 id="booking-cancel" className={cardTitle}>
          {tCancel("title")}
        </h2>
        {/* Always mounted: after a cancel the refreshed page is no longer cancellable, and the panel
            must keep showing the outcome (and any refunded after payout warning) it just got. */}
        <CancelPanel
          cancellable={isCancellable(booking.status, booking.departsAt) && confirming !== null}
          bookingId={booking.id}
          reference={booking.reference}
          departsAt={booking.departsAt}
          freeCancellationHours={booking.freeCancellationHours}
          refundAmount={money(
            confirming?.paid ?? { amountPiasters: booking.totalPiasters, currency: "EGP" },
          )}
          alreadyRefunded={refundedOutside}
          renderedAt={new Date().toISOString()}
          requestAskedAt={openRequest?.createdAt}
        />
      </section>

      {customTrip && (
        <OfferPanel
          title={customTrip.page.title}
          closeLabel={t("closeTrip")}
          closeHref={`/admin/bookings/${booking.reference}`}
        >
          <OfferView offer={customTrip} locale="en" />
        </OfferPanel>
      )}
    </div>
  );
}
