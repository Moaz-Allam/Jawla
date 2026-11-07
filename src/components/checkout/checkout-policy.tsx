import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { LEGAL_PATHS } from "@/lib/legal/content";

const LINK =
  "text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * Spec 0004 AC-14: the cancellation rules the tourist agrees to, with the hours snapshotted on the
 * booking (rule 2), and the acceptance line (checkout only; the booking page shows the rules alone).
 * The acceptance line links the terms and privacy pages in a new tab, so the hold stays open.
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
      {showAcceptance && (
        <p className="text-small font-semibold text-ink">
          {t.rich("accept", {
            terms: (chunks) => (
              <Link href={LEGAL_PATHS.terms} target="_blank" rel="noopener" className={LINK}>
                {chunks}
              </Link>
            ),
            privacy: (chunks) => (
              <Link href={LEGAL_PATHS.privacy} target="_blank" rel="noopener" className={LINK}>
                {chunks}
              </Link>
            ),
          })}
        </p>
      )}
    </section>
  );
}
