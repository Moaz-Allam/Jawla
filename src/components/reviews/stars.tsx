import { useTranslations } from "next-intl";
import type { AppLocale } from "@/i18n/routing";
import type { Rating } from "@/lib/reviews/queries";
import { formatRating } from "@/lib/reviews/format";
import { formatNumber } from "@/lib/trips/format";

export { formatRating };

// Spec 0022: star ratings. `Stars` draws 0 to 5 stars (a decimal average fills part of a star) as one
// image with a text equivalent such as "4.7 out of 5"; colour is never the only signal, the number
// is always written beside them. `RatingLine` is the trip card's "★ 4.7 (3)" and `RatingSummary` the
// trip and agency pages' "4.7 out of 5 · 3 reviews". Facts only (rule 2): no "best", no threshold.
// Universal components (no hooks beyond translations): they render on the server and in clients.

const STAR_PATH = "M12 2.8l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z";

function StarRow({ className }: { className: string }) {
  return (
    <span className={`flex ${className}`}>
      {[0, 1, 2, 3, 4].map((index) => (
        <svg
          key={index}
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
          className="size-[1em] shrink-0"
        >
          <path
            d={STAR_PATH}
            fill="currentColor"
            stroke="currentColor"
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
        </svg>
      ))}
    </span>
  );
}

export function Stars({
  value,
  label,
  className = "text-body",
}: {
  /** 0 to 5; a decimal fills part of a star. */
  value: number;
  /** The text equivalent, such as "4.7 out of 5"; left out when the same words are written beside. */
  label?: string;
  /** The size comes from the font size (stars are 1em). */
  className?: string;
}) {
  const percent = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      className={`relative inline-flex shrink-0 ${className}`}
    >
      <StarRow className="text-ink-faint" />
      <span className="absolute inset-y-0 start-0 overflow-hidden" style={{ width: `${percent}%` }}>
        <StarRow className="text-accent" />
      </span>
    </span>
  );
}

/** A trip card's "★ 4.7 (3)", in one line that never wraps (AC-8). */
export function RatingLine({ rating, locale }: { rating: Rating; locale: AppLocale }) {
  const t = useTranslations("reviews");
  const average = formatRating(rating.average, locale);
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-small text-ink">
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-4 text-accent">
        <path d={STAR_PATH} fill="currentColor" />
      </svg>
      <span aria-hidden="true">
        <span className="font-semibold">{average}</span>{" "}
        <span className="text-ink-muted">({formatNumber(rating.count, locale)})</span>
      </span>
      <span className="sr-only">
        {t("summary", { average, count: rating.count, number: formatNumber(rating.count, locale) })}
      </span>
    </span>
  );
}

/** The trip and agency pages' "★★★★★ 4.7 out of 5 · 3 reviews" (AC-6, AC-7). */
export function RatingSummary({
  rating,
  locale,
  className = "",
}: {
  rating: Rating;
  locale: AppLocale;
  className?: string;
}) {
  const t = useTranslations("reviews");
  const average = formatRating(rating.average, locale);
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-ink ${className}`}>
      <Stars value={rating.average} className="text-h3" />
      <span>
        {t("summary", { average, count: rating.count, number: formatNumber(rating.count, locale) })}
      </span>
    </p>
  );
}
