import { MinusIcon, PlusIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import { formatNumber } from "@/lib/trips/format";

// One less, the number, one more: travelers in the trip page's date picker and in the custom trip form.

export function Stepper({
  id,
  label,
  hint,
  value,
  locale,
  canDecrease,
  canIncrease,
  decreaseLabel,
  increaseLabel,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  locale: AppLocale;
  canDecrease: boolean;
  canIncrease: boolean;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (value: number) => void;
}) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-full border border-primary text-primary transition-colors hover:bg-primary hover:text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:border-ink-muted/30 disabled:text-ink-muted/50 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center justify-between gap-4 rounded-card bg-surface px-4 py-2">
      <div className="flex flex-col">
        <span id={`${id}-label`} className="text-body font-semibold text-ink">
          {label}
        </span>
        {hint && <span className="text-small text-ink-muted">{hint}</span>}
      </div>
      <div className="flex items-center gap-3" role="group" aria-labelledby={`${id}-label`}>
        <button
          type="button"
          className={button}
          disabled={!canDecrease}
          aria-label={decreaseLabel}
          onClick={() => onChange(value - 1)}
        >
          <MinusIcon />
        </button>
        <output
          aria-live="polite"
          className="min-w-6 text-center text-body font-semibold text-ink tabular-nums"
        >
          {formatNumber(value, locale)}
        </output>
        <button
          type="button"
          className={button}
          disabled={!canIncrease}
          aria-label={increaseLabel}
          onClick={() => onChange(value + 1)}
        >
          <PlusIcon />
        </button>
      </div>
    </div>
  );
}
