"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { type FormEvent, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { AppLocale } from "@/i18n/routing";
import { reserveErrorMessage } from "@/lib/bookings/messages";
import { applyPromoCode, removePromoCode } from "@/lib/bookings/promo-actions";

// Spec 0032 AC-8: "Have a promo code?" on the checkout page. A link opens one field and Apply; an
// applied code shows with Remove. The server decides the discount; the page then reloads its data so
// the summary and the Pay button show the new total. Shown only while the booking is a hold.

type Props = {
  reference: string;
  applied: { code: string } | null;
  /** The summary shows twice (phone and desktop): ids stay unique. */
  idSuffix: string;
};

export function PromoCodeField({ reference, applied, idSuffix }: Props) {
  const t = useTranslations("checkout");
  const locale = useLocale() as AppLocale;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputId = `promo-code-${idSuffix}`;

  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await applyPromoCode({ reference, code }).catch(() => ({
        ok: false as const,
        code: "unexpected",
      }));
      if (!result.ok) {
        setError(reserveErrorMessage(t, result, locale));
        return;
      }
      setCode("");
      setOpen(false);
      router.refresh();
    });
  };

  const remove = () => {
    setError(null);
    startTransition(async () => {
      const result = await removePromoCode({ reference }).catch(() => ({
        ok: false as const,
        code: "unexpected",
      }));
      if (!result.ok) {
        setError(reserveErrorMessage(t, result, locale));
        return;
      }
      router.refresh();
    });
  };

  if (applied) {
    return (
      <div className="flex flex-col gap-1.5">
        <p className="flex flex-wrap items-center justify-between gap-2 text-small">
          <span className="text-ink">{t("promo.applied", { code: applied.code })}</span>
          <button
            type="button"
            onClick={remove}
            disabled={pending}
            className="min-h-11 font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60"
          >
            {t("promo.remove")}
          </button>
        </p>
        {error && (
          <p role="alert" className="text-small font-semibold text-danger">
            {error}
          </p>
        )}
      </div>
    );
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11 self-start text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {t("promo.open")}
      </button>
    );
  }

  return (
    <form onSubmit={apply} noValidate className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-small font-semibold text-ink">
        {t("promo.label")}
      </label>
      <div className="flex gap-2">
        <input
          id={inputId}
          name="promoCode"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          dir="ltr"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="min-h-11 w-full min-w-0 rounded-field border border-ink-muted bg-surface px-3 text-body text-ink uppercase placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger"
        />
        <Button
          type="submit"
          variant="secondary"
          pending={pending}
          disabled={code.trim() === ""}
          className="shrink-0"
        >
          {t("promo.apply")}
        </Button>
      </div>
      {error && (
        <p id={`${inputId}-error`} role="alert" className="text-small font-semibold text-danger">
          {error}
        </p>
      )}
      <p className="text-small text-ink-muted">{t("promo.terms")}</p>
    </form>
  );
}
