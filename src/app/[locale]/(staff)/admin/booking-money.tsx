import { getTranslations } from "next-intl/server";
import type { StatusTone } from "@/components/ui/status-badge";
import { formatCairo } from "@/lib/admin/audit-format";
import type { AdminPayment, AdminRefund } from "@/lib/bookings/admin-queries";
import type { DisplayStatus } from "@/lib/bookings/status";
import { formatEgp } from "@/lib/trips/format";

// A booking's payments, refunds, and cancellation reason as admins see them (spec 0004 AC-36), shared
// by the departure page and the booking detail page (spec 0009 AC-3). Rendered on the server.

export const BOOKING_STATUS_TONES: Record<DisplayStatus, StatusTone> = {
  CHECKOUT_HOLD: "warning",
  PAYMENT_PENDING: "warning",
  EXPIRED: "neutral",
  CONFIRMED: "success",
  COMPLETED: "success",
  CUSTOMER_CANCELLED: "danger",
  AGENCY_CANCELLED: "danger",
  ADMIN_CANCELLED: "danger",
};

type DepartureT = Awaited<ReturnType<typeof getTranslations<"admin.departure">>>;

/** The system's own reasons have labels; anything else is an admin's own words (spec 0009 AC-3). */
const SYSTEM_REASONS = new Set([
  "seats_unavailable",
  "departure_unavailable",
  "amount_mismatch",
  "duplicate_payment",
  "booking_cancelled",
]);

export function money(amount: { amountPiasters: number; currency: string }): string {
  if (amount.currency === "EGP") return formatEgp(amount.amountPiasters, "en");
  return new Intl.NumberFormat("en", { style: "currency", currency: amount.currency }).format(
    amount.amountPiasters / 100,
  );
}

/**
 * A cancellation reason: a system reason through its label, an admin's text as escaped text (React
 * escapes it, rule 11).
 */
export function reasonText(reason: string, t: DepartureT): string {
  return SYSTEM_REASONS.has(reason)
    ? t(`bookings.refundReasons.${reason}` as Parameters<DepartureT>[0])
    : reason;
}

/** AC-36: every attempt with its state, its time, and why it failed. */
export function PaymentsList({ payments, t }: { payments: AdminPayment[]; t: DepartureT }) {
  if (payments.length === 0) {
    return <span className="text-ink-muted">{t("bookings.noPayment")}</span>;
  }
  return (
    <ol className="flex flex-col gap-1 text-small">
      {payments.map((payment) => {
        const time = payment.paidAt ?? payment.failedAt ?? payment.createdAt;
        const status = t(`bookings.paymentStatuses.${payment.status}` as Parameters<DepartureT>[0]);
        return (
          <li key={payment.id} className="whitespace-nowrap">
            {t("bookings.paymentLine", { status, time: formatCairo(time) })}
            {payment.failureReason && payment.status === "FAILED" && (
              <span className="block text-ink-muted">
                {t(`bookings.failureReasons.${payment.failureReason}` as Parameters<DepartureT>[0])}
              </span>
            )}
            {payment.paid && payment.status !== "PAID" && (
              <span className="block text-ink-muted">
                {t("bookings.paidAmount", { amount: money(payment.paid) })}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** AC-36: any refund with its state, amount, and reason. */
export function RefundsList({ refunds, t }: { refunds: AdminRefund[]; t: DepartureT }) {
  if (refunds.length === 0) return <span className="text-ink-muted">—</span>;
  return (
    <ul className="flex flex-col gap-1 text-small">
      {refunds.map((refund) => (
        <li key={refund.id}>
          <span className="whitespace-nowrap">
            {t("bookings.refundLine", {
              status: t(`bookings.refundStatuses.${refund.status}` as Parameters<DepartureT>[0]),
              amount: money({ amountPiasters: refund.amountPiasters, currency: refund.currency }),
            })}
          </span>
          <span className="block text-ink-muted">
            {refund.reason
              ? reasonText(refund.reason, t)
              : refund.manual
                ? t("bookings.refundManual")
                : null}
          </span>
          <span className="block text-ink-muted">
            {formatCairo(refund.refundedAt ?? refund.createdAt)}
          </span>
        </li>
      ))}
    </ul>
  );
}
