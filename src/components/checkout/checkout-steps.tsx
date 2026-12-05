import { useTranslations } from "next-intl";

// Spec 0013 round 4, AC-18: where the tourist is in booking, "1 Date · 2 Details · 3 Pay". The date
// is already chosen when checkout opens; paying happens on the payment page, so this page is always
// step 2. Plain text, no links: going back to the date is the "choose another date" path.

const STEPS = ["date", "details", "pay"] as const;

export function CheckoutSteps({ current }: { current: (typeof STEPS)[number] }) {
  const t = useTranslations("checkout.steps");
  const at = STEPS.indexOf(current);
  return (
    <nav aria-label={t("label")}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small">
        {STEPS.map((step, index) => (
          <li key={step} className="flex items-center gap-2">
            {index > 0 && (
              <span aria-hidden="true" className="text-ink-muted">
                ·
              </span>
            )}
            <span
              aria-current={index === at ? "step" : undefined}
              className={index === at ? "font-semibold text-ink" : "text-ink-muted"}
            >
              <span
                aria-hidden="true"
                className={`me-1.5 inline-flex size-6 items-center justify-center rounded-full text-small ${
                  index === at ? "bg-ink text-surface" : "bg-muted text-ink-muted"
                }`}
              >
                {index + 1}
              </span>
              <span className="sr-only">{t("number", { number: index + 1 })} </span>
              {t(step)}
            </span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
