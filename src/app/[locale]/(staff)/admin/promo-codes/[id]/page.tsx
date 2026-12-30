import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";
import { getPromoCode, promoBookings, promoChoices } from "@/lib/promo/queries";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import { PromoCodeForm, PromoStatusButtons } from "../promo-code-form";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.promoCodes" });
  return { title: t("metaTitle") };
}

// Spec 0032 AC-1: one code: its settings, its status, and every booking that paid with it.
export default async function AdminPromoCodePage({ params }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const supabase = await createClient();
  const [code, bookings, choices, t, statuses] = await Promise.all([
    getPromoCode(supabase, id.data),
    promoBookings(supabase, id.data),
    promoChoices(supabase),
    getTranslations({ locale: "en", namespace: "admin.promoCodes" }),
    getTranslations({ locale: "en", namespace: "admin.departure.bookings.statuses" }),
  ]);
  if (!code) notFound();
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/admin/promo-codes"
          className="text-small font-semibold text-primary underline underline-offset-4"
        >
          {t("back")}
        </Link>
        <h1 className="mt-2 text-h1 font-bold text-primary md:text-h1-lg" dir="ltr">
          {code.code}
        </h1>
        <p className="mt-1 text-body text-ink-muted">
          {t("summary", {
            used: code.used,
            discount: formatEgp(code.discountPiasters, "en"),
          })}
        </p>
      </div>

      <section aria-labelledby="promo-status" className={card}>
        <h2 id="promo-status" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("statusTitle", { status: t(`status.${code.status}`) })}
        </h2>
        <p className="mt-1 mb-4 max-w-2xl text-small text-ink-muted">{t("statusIntro")}</p>
        <PromoStatusButtons id={code.id} status={code.status} />
      </section>

      <section aria-labelledby="promo-edit" className={card}>
        <h2 id="promo-edit" className="mb-4 text-h2 font-bold text-ink md:text-h2-lg">
          {t("editTitle")}
        </h2>
        <PromoCodeForm code={code} choices={choices} today={cairoToday()} />
      </section>

      <section aria-labelledby="promo-bookings" className={card}>
        <h2 id="promo-bookings" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("bookingsTitle")}
        </h2>
        {bookings.length === 0 ? (
          <p className="mt-2 text-body text-ink-muted">{t("noBookings")}</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-small">
              <thead>
                <tr className="border-b border-ink-muted/20 text-ink-muted">
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.booking")}</th>
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.paidOn")}</th>
                  <th className="py-2 pe-4 text-start font-semibold">
                    {t("columns.bookingStatus")}
                  </th>
                  <th className="py-2 pe-4 text-end font-semibold">{t("columns.paid")}</th>
                  <th className="py-2 text-end font-semibold">{t("columns.discount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-muted/15">
                {bookings.map((booking) => (
                  <tr key={booking.reference}>
                    <td className="py-3 pe-4">
                      <Link
                        href={`/admin/bookings/${booking.reference}`}
                        className="font-semibold text-primary underline underline-offset-4"
                      >
                        {booking.reference}
                      </Link>
                    </td>
                    <td className="py-3 pe-4 text-ink">
                      {booking.confirmedAt ? formatCairo(booking.confirmedAt) : ""}
                    </td>
                    <td className="py-3 pe-4 text-ink">
                      {statuses.has(booking.status)
                        ? statuses(booking.status as "CONFIRMED")
                        : booking.status}
                    </td>
                    <td className="py-3 pe-4 text-end text-ink">
                      {formatEgp(booking.totalPiasters, "en")}
                    </td>
                    <td className="py-3 text-end text-ink">
                      {formatEgp(booking.discountPiasters, "en")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
