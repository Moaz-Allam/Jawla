import { getTranslations } from "next-intl/server";
import type { AppLocale } from "@/i18n/routing";

/**
 * Spec 0004 AC-14: the cancellation rules the tourist agrees to, with the hours snapshotted on the
 * booking (rule 2), and the acceptance line (checkout only; the booking page shows the rules alone).
 */
export async function CheckoutPolicy({
  hours,
  locale,
  showAcceptance = true,
}: {
  hours: number;
  locale: AppLocale;
  showAcceptance?: boolean;
}) {
  const t = await getTranslations({ locale, namespace: "checkout.cancellation" });
  const rules = await getTranslations({ locale, namespace: "trip.cancellation" });
  return (
    <section aria-labelledby="policy-title" className="flex flex-col gap-2">
      <h2 id="policy-title" className="text-body font-bold text-ink">
        {t("title")}
      </h2>
      <ul className="flex list-disc flex-col gap-1 ps-5 text-small text-ink">
        <li>{rules("free", { hours })}</li>
        <li>{rules("late", { hours })}</li>
        <li>{rules("agency")}</li>
      </ul>
      {showAcceptance && <p className="text-small font-semibold text-ink">{t("accept")}</p>}
    </section>
  );
}
