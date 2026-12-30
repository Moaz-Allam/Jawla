import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge, type StatusTone } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { requireStaffPage } from "@/lib/auth/session";
import { cairoToday } from "@/lib/departures/time";
import { promoDayLabel } from "@/lib/promo/cairo-dates";
import { listPromoCodes, type PromoCodeRow, promoChoices } from "@/lib/promo/queries";
import { createClient } from "@/lib/supabase/server";
import { formatEgp } from "@/lib/trips/format";
import { PromoCodeForm } from "./promo-code-form";

type Props = { searchParams: Promise<{ archived?: string | string[] }> };

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.promoCodes" });
  return { title: t("metaTitle") };
}

const STATUS_TONES: Record<PromoCodeRow["status"], StatusTone> = {
  active: "success",
  paused: "warning",
  archived: "neutral",
};

const tab =
  "inline-flex min-h-11 items-center rounded-pill px-4 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0032 AC-1: Admin -> Promo codes. Each code with its percent, dates, and how many people have
// used it so far (paid bookings, counted by the database), and a form to create a new one.
export default async function AdminPromoCodesPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const archived = (await searchParams).archived === "1";
  const supabase = await createClient();
  const [codes, choices, t] = await Promise.all([
    listPromoCodes(supabase, { archived }),
    promoChoices(supabase),
    getTranslations({ locale: "en", namespace: "admin.promoCodes" }),
  ]);
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>

      <nav aria-label={t("listsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {[false, true].map((item) => (
            <li key={String(item)}>
              <Link
                href={item ? "/admin/promo-codes?archived=1" : "/admin/promo-codes"}
                aria-current={archived === item ? "page" : undefined}
                className={`${tab} ${archived === item ? "bg-primary text-surface" : "bg-surface text-ink hover:text-primary"}`}
              >
                {t(item ? "archivedList" : "currentList")}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="promo-list" className={card}>
        <h2 id="promo-list" className="sr-only">
          {t(archived ? "archivedList" : "currentList")}
        </h2>
        {codes.length === 0 ? (
          <p className="text-body text-ink-muted">{t("empty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-start text-small">
              <thead>
                <tr className="border-b border-ink-muted/20 text-ink-muted">
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.code")}</th>
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.percent")}</th>
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.status")}</th>
                  <th className="py-2 pe-4 text-start font-semibold">{t("columns.dates")}</th>
                  <th className="py-2 pe-4 text-end font-semibold">{t("columns.used")}</th>
                  <th className="py-2 text-end font-semibold">{t("columns.discount")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-muted/15">
                {codes.map((code) => {
                  const live = code.live;
                  return (
                    <tr key={code.id}>
                      <td className="py-3 pe-4">
                        <Link
                          href={`/admin/promo-codes/${code.id}`}
                          className="font-semibold text-primary underline underline-offset-4"
                          dir="ltr"
                        >
                          {code.code}
                        </Link>
                        <span className="block text-ink-muted" dir="auto">
                          {code.label}
                        </span>
                      </td>
                      <td className="py-3 pe-4 text-ink">
                        {t("percentValue", { percent: code.percent })}
                      </td>
                      <td className="py-3 pe-4">
                        <span className="flex flex-wrap gap-1">
                          <StatusBadge tone={STATUS_TONES[code.status]}>
                            {t(`status.${code.status}`)}
                          </StatusBadge>
                          {live && live !== "live" && (
                            <StatusBadge tone="neutral">{t(`live.${live}`)}</StatusBadge>
                          )}
                        </span>
                      </td>
                      <td className="py-3 pe-4 text-ink">
                        {code.endsAt
                          ? t("datesRange", {
                              from: promoDayLabel(code.startsAt),
                              to: promoDayLabel(code.endsAt, { last: true }),
                            })
                          : t("datesFrom", { from: promoDayLabel(code.startsAt) })}
                      </td>
                      <td className="py-3 pe-4 text-end text-ink">
                        {code.used}
                        {code.held > 0 && (
                          <span className="block text-ink-muted">
                            {t("held", { count: code.held })}
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-end text-ink">
                        {formatEgp(code.discountPiasters, "en")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!archived && (
        <section aria-labelledby="promo-new" className={card}>
          <h2 id="promo-new" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("newTitle")}
          </h2>
          <p className="mt-1 mb-4 max-w-2xl text-small text-ink-muted">{t("newIntro")}</p>
          <PromoCodeForm choices={choices} today={cairoToday()} />
        </section>
      )}
    </div>
  );
}
