"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { Button, buttonClasses } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { ClockIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useFormAction } from "@/components/ui/use-form-action";
import { Link } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { type CheckoutResult, cancelReservation, payBooking } from "@/lib/bookings/actions";
import { checkoutTotal, hasTwoPrices, type OfferedAddOn } from "@/lib/bookings/add-ons";
import { errorKeyForField } from "@/lib/bookings/form-fields";
import { reserveErrorMessage } from "@/lib/bookings/messages";
import { track } from "@/lib/observability/analytics";
import { formatUnits } from "@/lib/fx/convert";
import { formatEgp, formatNumber } from "@/lib/trips/format";

// The live part of the checkout page (spec 0004 AC-14 to AC-16, AC-20, AC-21, AC-25, AC-33): the
// countdown to the end of the hold (corrected for the browser's clock with the server's time), the
// traveler details form whose Pay button saves and opens XPay's page in one step, the "Continue to
// payment" panel while a payment is open, the "not completed" notice read from the database, Cancel
// reservation, and the expired and cancelled states. The server decides expiry and payment state;
// this only shows them. Inputs are masked from session replay (maskAllInputs) and the form is
// excluded from autocapture.

type Slot = { type: "adult" | "child"; savedName: string; savedNationality?: string };

/** What the database says about payments, decided on the server for this page load. */
export type PaymentState =
  | { kind: "none" }
  | { kind: "open"; checkoutUrl: string | null }
  | { kind: "failed"; attemptsLeft: number }
  | { kind: "exhausted"; max: number };

type Props = {
  locale: AppLocale;
  reference: string;
  tripId: string;
  tripSlug: string;
  /** Spec 0033: booked from an offer; it has no public page, so every way back is the offers. */
  custom: boolean;
  departureId: string;
  adults: number;
  childCount: number;
  holdExpiresAt: string;
  serverNow: number;
  initiallyExpired: boolean;
  holdMinutes: number;
  total: string;
  slots: Slot[];
  saved: { email: string; phone: string; nationality: string };
  /**
   * Spec 0019 AC-10: a signed in tourist's fields that come from the account and are read only (the
   * email always; the name and nationality once saved). Null for a guest. The server applies the
   * same whatever the form sends; this only shows it.
   */
  locked: { email: boolean; name: boolean; nationality: boolean } | null;
  /** Spec 0029: a signed in tourist may save the card; `saved` names the one they have. Null: not offered. */
  cards: { saved: { brand: string; last4: string } | null } | null;
  countries: { code: string; name: string }[];
  /** The "Most chosen" nationalities shown first (spec 0013 AC-18). */
  commonCountries: { code: string; name: string }[];
  payment: PaymentState;
  /**
   * Spec 0034: what the trip sells beside its price, and what this hold has chosen so far; the seats'
   * price and the promo code, so the form shows the total that Pay will charge (the database prices it).
   */
  addOns: OfferedAddOn[];
  chosenAddOns: string[];
  /** Spec 0034: `both` asks each booking how it joins. */
  join: "meeting" | "hotel" | "both" | null;
  joinsBy: "meeting" | "hotel" | null;
  hotelName: string;
  /** Spec 0035: the cities a trip leaves from, when each booking picks one, and this hold's pick. */
  cities: { code: string; name: string }[];
  departureCity: string | null;
  seatsPiasters: number;
  promo: { percent: number; maxDiscountPiasters: number | null } | null;
  summaryPhone: ReactNode;
  summaryDesktop: ReactNode;
  policy: ReactNode;
  support: ReactNode;
};

type Phase = "active" | "expired" | "cancelled";

const WARNING_MS = 60_000;

function clock(ms: number, locale: AppLocale): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const pad = (value: number) => formatNumber(value, locale).padStart(2, formatNumber(0, locale));
  return `${pad(minutes)}:${pad(seconds % 60)}`;
}

export function CheckoutHold(props: Props) {
  const { locale, reference, holdExpiresAt, serverNow, payment } = props;
  const t = useTranslations("checkout");
  const expiresAt = Date.parse(holdExpiresAt);
  const [phase, setPhase] = useState<Phase>(props.initiallyExpired ? "expired" : "active");
  // The first render uses the server's time, so the server HTML and hydration agree.
  const [remaining, setRemaining] = useState(expiresAt - serverNow);
  const abandoned = useRef(false);

  const analytics = {
    booking_reference: reference,
    trip_id: props.tripId,
    departure_id: props.departureId,
    adults: props.adults,
    children: props.childCount,
  };
  const analyticsRef = useRef(analytics);
  // With a payment open the hold may end while the tourist pays: the provider decides then (a late
  // payment confirms when seats are still free, else it is refunded, AC-24), so no expired screen.
  const paymentOpen = payment.kind === "open";

  useEffect(() => {
    if (phase !== "active") return;
    // Browser clock + offset ≈ server clock.
    const offset = serverNow - Date.now();
    const tick = () => {
      const left = expiresAt - (Date.now() + offset);
      setRemaining(left);
      if (left <= 0 && !paymentOpen) {
        setPhase("expired");
        if (!abandoned.current) {
          abandoned.current = true;
          track("checkout_abandoned", { ...analyticsRef.current, reason: "expired" });
        }
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [phase, expiresAt, serverNow, paymentOpen]);

  function onCancelled() {
    if (!abandoned.current) {
      abandoned.current = true;
      track("checkout_abandoned", { ...analyticsRef.current, reason: "cancelled" });
    }
    setPhase("cancelled");
  }

  if (phase !== "active") {
    const cancelled = phase === "cancelled";
    return (
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-10">
        <section className="flex flex-col gap-4 rounded-card bg-muted p-5">
          <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
            {!cancelled
              ? t("expired.title")
              : props.custom
                ? t("custom.cancelled")
                : t("cancel.done")}
          </h1>
          {!cancelled && (
            <p role="status" className="text-body text-ink">
              {props.custom ? t("custom.expired") : t("expired.body")}
            </p>
          )}
          <div>
            <Link
              href={props.custom ? "/custom-trips" : `/trips/${props.tripSlug}#dates`}
              className={buttonClasses("primary")}
            >
              {props.custom ? t("custom.back") : cancelled ? t("cancel.back") : t("expired.action")}
            </Link>
          </div>
          {props.support}
        </section>
        <div className="hidden lg:block">{props.summaryDesktop}</div>
      </div>
    );
  }

  const urgent = remaining <= WARNING_MS;
  const holdEnded = paymentOpen && remaining <= 0;
  // Paying is possible unless a payment is still open or the attempts are used up.
  const canPay = payment.kind === "none" || payment.kind === "failed";

  return (
    <>
      {holdEnded ? (
        <p
          role="status"
          className="rounded-card border border-primary/20 bg-primary/5 px-4 py-3 text-body text-ink"
        >
          {t("payment.holdEnded")}
        </p>
      ) : (
        <div
          className={`flex flex-col gap-1 rounded-card border px-4 py-3 ${
            urgent ? "border-danger/40 bg-danger/5" : "border-primary/20 bg-primary/5"
          }`}
        >
          <p className="flex items-center gap-2 text-body font-semibold text-ink">
            <ClockIcon className={`size-5 ${urgent ? "text-danger" : "text-primary"}`} />
            <span role="timer" aria-live="off">
              {t("timer", { time: clock(remaining, locale) })}
            </span>
          </p>
          <p className="text-small text-ink-muted">
            {t(props.custom ? "custom.timerHint" : "timerHint", {
              count: props.holdMinutes,
              minutes: formatNumber(props.holdMinutes, locale),
            })}
          </p>
          <p role="status" className="sr-only">
            {urgent ? t("timerWarning") : ""}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <h1 className="font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md">
          {t("title")}
        </h1>
        <p className="text-small text-ink-muted" dir="auto">
          {t("reference", { reference })}
        </p>
      </div>

      {props.summaryPhone}

      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start lg:gap-10">
        <div className="flex flex-col gap-6">
          {payment.kind === "failed" && (
            <Notice tone="error">
              {t("payment.notCompleted")}{" "}
              {t("payment.attemptsLeft", {
                count: payment.attemptsLeft,
                number: formatNumber(payment.attemptsLeft, locale),
              })}
            </Notice>
          )}
          {payment.kind === "exhausted" && (
            <Notice tone="error">
              {reserveErrorMessage(
                t,
                { ok: false, code: "payment_attempts_exhausted", detail: { max: payment.max } },
                locale,
              )}
            </Notice>
          )}
          {payment.kind === "open" && <OpenPayment checkoutUrl={payment.checkoutUrl} />}
          {canPay && (
            <DetailsForm {...props} analytics={analytics} onExpired={() => setPhase("expired")} />
          )}
          <div className="flex flex-col gap-6 rounded-card bg-muted p-5">
            {props.policy}
            <CancelReservation
              reference={reference}
              custom={props.custom}
              onCancelled={onCancelled}
            />
            {props.support}
          </div>
        </div>
        <div className="hidden lg:sticky lg:top-6 lg:block">{props.summaryDesktop}</div>
      </div>

      {/* Phones: total and the form's Pay button within thumb reach (175326 pattern). */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-ink-muted/20 bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-bar lg:hidden">
        <div className="mx-auto flex max-w-page items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col">
            <span className="text-body font-bold text-ink" dir="ltr">
              {props.total}
            </span>
            {!holdEnded && (
              <span className={`text-small ${urgent ? "text-danger" : "text-ink-muted"}`}>
                {t("timer", { time: clock(remaining, locale) })}
              </span>
            )}
          </div>
          {canPay && (
            <button
              type="submit"
              form="checkout-form"
              className={buttonClasses("primary", "shrink-0")}
            >
              <span dir="auto">{t("payment.pay", { amount: props.total })}</span>
            </button>
          )}
          {payment.kind === "open" && payment.checkoutUrl && (
            <a href={payment.checkoutUrl} className={buttonClasses("primary", "shrink-0")}>
              {t("payment.continue")}
            </a>
          )}
        </div>
      </div>
    </>
  );
}

/** AC-14: Back from XPay's page while the payment is open: resume it, or cancel below. */
function OpenPayment({ checkoutUrl }: { checkoutUrl: string | null }) {
  const t = useTranslations("checkout.payment");
  return (
    <section className="flex flex-col gap-3 rounded-card border border-primary/20 bg-primary/5 p-5">
      <h2 className="text-body font-bold text-ink">{t("openTitle")}</h2>
      <p className="text-small text-ink">{t("openBody")}</p>
      {checkoutUrl && (
        <div>
          <a href={checkoutUrl} className={buttonClasses("primary")}>
            {t("continue")}
          </a>
        </div>
      )}
    </section>
  );
}

type PayState =
  | CheckoutResult<{ redirectTo: string; external: boolean }>
  | { ok: true; redirecting: true }
  | null;

function DetailsForm({
  locale,
  reference,
  slots,
  saved,
  locked,
  cards,
  countries,
  commonCountries,
  total,
  analytics,
  onExpired,
  addOns,
  chosenAddOns,
  join,
  joinsBy,
  hotelName,
  cities,
  departureCity,
  seatsPiasters,
  promo,
}: Props & { analytics: Record<string, string | number>; onExpired: () => void }) {
  const t = useTranslations("checkout");
  // Spec 0034: the add-ons, the way of joining, and the live total they make. Each traveler pays the
  // price for their own nationality (owner 2026-12-30), so a trip whose add-ons have two prices asks
  // the other travelers' nationalities too, and shows no total until each is chosen.
  const [nationality, setNationality] = useState(saved.nationality);
  const [othersNationality, setOthersNationality] = useState<readonly string[]>(() =>
    slots.map((slot) => slot.savedNationality ?? ""),
  );
  const asksEach = slots.length > 1 && addOns.some(hasTwoPrices);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(chosenAddOns.filter((key) => addOns.some((addOn) => addOn.key === key))),
  );
  const [way, setWay] = useState<"meeting" | "hotel" | null>(joinsBy);
  const [city, setCity] = useState<string | null>(
    cities.some((item) => item.code === departureCity) ? departureCity : null,
  );
  const nationalities = slots.map((_, index) =>
    index === 0 ? nationality : asksEach ? othersNationality[index] : nationality,
  );
  const live = checkoutTotal({
    seatsPiasters,
    nationalities,
    offered: addOns,
    chosen: [...chosen],
    promo,
  });
  const sells = addOns.length > 0;
  const payLabel = !sells ? total : live ? formatEgp(live.totalPiasters, locale) : null;
  const fromAccount = t.rich("form.lockedSaved", {
    link: (chunks) => (
      <Link
        href="/account"
        className="font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        {chunks}
      </Link>
    ),
  });
  const lockedClass = "read-only:border-ink-muted/40 read-only:bg-muted";
  const nationalityName =
    locked?.nationality === true
      ? (countries.find((country) => country.code === saved.nationality)?.name ?? saved.nationality)
      : null;
  const { state, pending, onSubmit, ready } = useFormAction<PayState>(
    async (_previous, formData) => {
      const result = await payBooking({
        reference,
        email: String(formData.get("email") ?? ""),
        phone: String(formData.get("phone") ?? ""),
        nationality: String(formData.get("nationality") ?? ""),
        travelers: slots.map((slot, index) => ({
          fullName: String(formData.get(`traveler-${index}`) ?? ""),
          type: slot.type,
          ...(index > 0 && asksEach
            ? { nationality: String(formData.get(`traveler-nationality-${index}`) ?? "") }
            : {}),
        })),
        saveCard: formData.get("saveCard") === "yes",
        addOns: [...chosen],
        ...(join === "both" && way ? { joinsBy: way } : {}),
        ...(join === "both" && way === "hotel"
          ? { hotelName: String(formData.get("hotelName") ?? "") }
          : {}),
        ...(cities.length > 0 && city ? { departureCity: city } : {}),
      }).catch(() => ({ ok: false as const, code: "payment_unavailable" }));
      if (!result.ok) return result;
      // Sent with sendBeacon so the navigation to the payment page does not drop it (AC-33).
      if (result.data.external) track("payment_attempted", analytics, { beacon: true });
      window.location.assign(result.data.redirectTo);
      return { ok: true, redirecting: true };
    },
    null,
  );

  // The server said the hold ended (the countdown may lag the server by a second or two).
  useEffect(() => {
    if (state && !state.ok && state.code === "hold_expired") onExpired();
  }, [state, onExpired]);

  // AC-18: a field the tourist changed since the last submit shows no error until the next submit.
  // The set is tied to the result it clears, so a new result starts with nothing cleared.
  const [changed, setChanged] = useState<{ result: PayState; keys: ReadonlySet<string> }>({
    result: null,
    keys: new Set(),
  });
  const cleared = changed.result === state ? changed.keys : new Set<string>();
  const onFieldChange = (event: FormEvent<HTMLFormElement>) => {
    const target = event.target as HTMLInputElement | HTMLSelectElement;
    if (target.name === "nationality") setNationality(target.value);
    const other = /^traveler-nationality-(\d+)$/.exec(target.name);
    if (other) {
      const index = Number(other[1]);
      setOthersNationality((now) => now.map((value, at) => (at === index ? target.value : value)));
    }
    const key = target.name === "hotelName" ? "hotelName" : errorKeyForField(target.name);
    if (!key || cleared.has(key)) return;
    setChanged({ result: state, keys: new Set([...cleared, key]) });
  };

  const fields = state && !state.ok ? (state.fields ?? {}) : {};
  const fieldError = (key: string) => {
    const code = cleared.has(key) ? undefined : fields[key];
    return code ? reserveErrorMessage(t, { ok: false, code }, locale) : undefined;
  };
  const formError =
    state && !state.ok && Object.keys(fields).length === 0
      ? reserveErrorMessage(t, state, locale)
      : null;
  const redirecting = Boolean(state?.ok);
  const typeLabel = (type: Slot["type"]) => (type === "adult" ? t("form.adult") : t("form.child"));

  return (
    <form
      id="checkout-form"
      method="post"
      noValidate
      onSubmit={onSubmit}
      onChange={onFieldChange}
      data-ph-mask
      className="ph-no-capture flex flex-col gap-6 rounded-card bg-muted p-5"
    >
      <fieldset className="flex flex-col gap-4">
        <legend className="text-body font-bold text-ink">{t("form.leadTitle")}</legend>
        <p className="text-small text-ink-muted">{t("form.leadIntro")}</p>
        <Field
          name="traveler-0"
          label={t("form.fullName")}
          autoComplete="name"
          maxLength={120}
          required
          defaultValue={slots[0]?.savedName}
          readOnly={locked?.name === true}
          hint={locked?.name ? fromAccount : undefined}
          error={fieldError("travelers.0.fullName")}
          className={lockedClass}
          dir="auto"
        />
        <Field
          name="email"
          type="email"
          label={t("form.email")}
          autoComplete="email"
          inputMode="email"
          maxLength={254}
          required
          defaultValue={saved.email}
          readOnly={locked?.email === true}
          hint={locked?.email ? t("form.lockedEmail") : undefined}
          error={fieldError("email")}
          className={lockedClass}
          dir="ltr"
        />
        <Field
          name="phone"
          type="tel"
          label={t("form.phone")}
          hint={t("form.phoneHint")}
          autoComplete="tel"
          inputMode="tel"
          maxLength={24}
          required
          defaultValue={saved.phone}
          error={fieldError("phone")}
          dir="ltr"
        />
        {nationalityName !== null ? (
          <>
            {/* A read only select can't exist (a disabled one is not sent): the name shows in a
                read only box and the code goes in a hidden field. */}
            <Field
              name="nationality-name"
              id="field-nationality"
              label={t("form.nationality")}
              value={nationalityName}
              readOnly
              hint={fromAccount}
              className={lockedClass}
            />
            <input type="hidden" name="nationality" value={saved.nationality} />
          </>
        ) : (
          <SelectField
            name="nationality"
            label={t("form.nationality")}
            required
            defaultValue={saved.nationality}
            error={fieldError("nationality")}
          >
            <option value="">{t("form.nationalityPlaceholder")}</option>
            {commonCountries.length > 0 && (
              <optgroup label={t("form.nationalityCommon")}>
                {commonCountries.map((country) => (
                  <option key={country.code} value={country.code}>
                    {country.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={t("form.nationalityAll")}>
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </optgroup>
          </SelectField>
        )}
      </fieldset>

      {slots.length > 1 && (
        <fieldset className="flex flex-col gap-4 border-t border-ink-muted/20 pt-6">
          <legend className="text-body font-bold text-ink">{t("form.othersTitle")}</legend>
          <p className="text-small text-ink-muted">{t("form.othersIntro")}</p>
          {slots.slice(1).map((slot, offset) => {
            const index = offset + 1;
            const label = t("form.traveler", {
              number: formatNumber(index + 1, locale),
              type: typeLabel(slot.type),
            });
            return (
              <div key={index} className="flex flex-col gap-4">
                <Field
                  name={`traveler-${index}`}
                  label={label}
                  autoComplete="off"
                  maxLength={120}
                  required
                  defaultValue={slot.savedName}
                  error={fieldError(`travelers.${index}.fullName`)}
                  dir="auto"
                />
                {asksEach && (
                  <SelectField
                    name={`traveler-nationality-${index}`}
                    label={t("form.travelerNationality", { traveler: label })}
                    hint={t("addOns.nationalityHint")}
                    defaultValue={slot.savedNationality ?? ""}
                    error={fieldError(`travelers.${index}.nationality`)}
                  >
                    <option value="">{t("form.nationalityPlaceholder")}</option>
                    {commonCountries.length > 0 && (
                      <optgroup label={t("form.nationalityCommon")}>
                        {commonCountries.map((country) => (
                          <option key={country.code} value={country.code}>
                            {country.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label={t("form.nationalityAll")}>
                      {countries.map((country) => (
                        <option key={country.code} value={country.code}>
                          {country.name}
                        </option>
                      ))}
                    </optgroup>
                  </SelectField>
                )}
              </div>
            );
          })}
        </fieldset>
      )}

      {cards && (
        <div className="flex flex-col gap-3 border-t border-ink-muted/20 pt-6">
          {cards.saved && (
            <p className="text-small text-ink">
              {t("savedCards.have", {
                brand: cards.saved.brand,
                last4: `\u2066${cards.saved.last4}\u2069`,
              })}
            </p>
          )}
          <label className="flex min-h-11 items-center gap-3 text-body text-ink">
            <input
              type="checkbox"
              name="saveCard"
              value="yes"
              aria-describedby="save-card-hint"
              className="size-5 shrink-0 accent-primary"
            />
            {t("savedCards.save")}
          </label>
          <p id="save-card-hint" className="text-small text-ink-muted">
            {t("savedCards.hint")}
          </p>
        </div>
      )}

      {sells && (
        <fieldset className="flex flex-col gap-4 border-t border-ink-muted/20 pt-6">
          <legend className="text-body font-bold text-ink">{t("addOns.title")}</legend>
          <p className="text-small text-ink-muted">{t("addOns.intro", { count: slots.length })}</p>
          <ul className="flex flex-col gap-3">
            {addOns.map((addOn) => {
              const two = hasTwoPrices(addOn);
              // Spec 0039: a price in dollars or euros, and what it is in pounds today.
              const price = (amount: number, currency: typeof addOn.currency, piasters: number) =>
                currency === "EGP"
                  ? formatEgp(piasters, locale)
                  : addOn.priced
                    ? t("addOns.converted", {
                        price: formatUnits(amount, currency, locale),
                        egp: formatEgp(piasters, locale),
                      })
                    : formatUnits(amount, currency, locale);
              return (
                <li key={addOn.key}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-body text-ink">
                    {/* Spec 0035: an activity every traveler has is ticked, and cannot be unticked. */}
                    <input
                      type="checkbox"
                      checked={addOn.required || chosen.has(addOn.key)}
                      disabled={addOn.required}
                      aria-describedby={addOn.required ? `required-${addOn.key}` : undefined}
                      onChange={() =>
                        setChosen((now) => {
                          const next = new Set(now);
                          if (next.has(addOn.key)) next.delete(addOn.key);
                          else next.add(addOn.key);
                          return next;
                        })
                      }
                      className="mt-1 size-5 shrink-0 accent-primary"
                    />
                    <span className="min-w-0">
                      <span dir="auto">{locale === "ar" ? addOn.textAr : addOn.text}</span>
                      {addOn.required && (
                        <span
                          id={`required-${addOn.key}`}
                          className="block text-small text-ink-muted"
                        >
                          {t("addOns.required")}
                        </span>
                      )}
                      {two ? (
                        <>
                          <strong className="block text-small font-semibold">
                            {t("addOns.egyptians", {
                              price: price(addOn.amount, addOn.currency, addOn.egpPiasters),
                            })}
                          </strong>
                          <strong className="block text-small font-semibold">
                            {t("addOns.others", {
                              price: price(
                                addOn.foreignAmount,
                                addOn.foreignCurrency,
                                addOn.foreignPiasters,
                              ),
                            })}
                          </strong>
                        </>
                      ) : (
                        <strong className="block text-small font-semibold">
                          {t("addOns.yourPrice", {
                            price: price(addOn.amount, addOn.currency, addOn.egpPiasters),
                          })}
                        </strong>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
          {addOns.some(hasTwoPrices) && (
            <p className="text-small text-ink-muted">{t("addOns.rateNote")}</p>
          )}
          {addOns.some((addOn) => addOn.currency !== "EGP" || addOn.foreignCurrency !== "EGP") && (
            <p className="text-small text-ink-muted">{t("addOns.currencyNote")}</p>
          )}
        </fieldset>
      )}

      {cities.length > 0 && (
        <fieldset className="flex flex-col gap-4 border-t border-ink-muted/20 pt-6">
          <legend className="text-body font-bold text-ink">{t("city.title")}</legend>
          <p className="text-small text-ink-muted">{t("city.intro")}</p>
          {cities.map((option) => (
            <label
              key={option.code}
              className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink"
            >
              <input
                type="radio"
                name="departureCity"
                value={option.code}
                checked={city === option.code}
                required
                onChange={() => setCity(option.code)}
                className="size-5 shrink-0 accent-primary"
              />
              {option.name}
            </label>
          ))}
          {fieldError("departureCity") && (
            <p className="text-small font-semibold text-danger" role="alert">
              {fieldError("departureCity")}
            </p>
          )}
        </fieldset>
      )}

      {join === "both" && (
        <fieldset className="flex flex-col gap-4 border-t border-ink-muted/20 pt-6">
          <legend className="text-body font-bold text-ink">{t("join.title")}</legend>
          <p className="text-small text-ink-muted">{t("join.intro")}</p>
          {(["meeting", "hotel"] as const).map((option) => (
            <label
              key={option}
              className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink"
            >
              <input
                type="radio"
                name="joinsBy"
                value={option}
                checked={way === option}
                onChange={() => setWay(option)}
                className="size-5 shrink-0 accent-primary"
              />
              {t(`join.${option}`)}
            </label>
          ))}
          {way === "hotel" && (
            <Field
              name="hotelName"
              label={t("join.hotelName")}
              hint={t("join.hotelHint")}
              autoComplete="off"
              maxLength={80}
              required
              defaultValue={hotelName}
              error={fieldError("hotelName")}
              dir="auto"
            />
          )}
        </fieldset>
      )}

      {sells && (
        <dl className="flex flex-col gap-2 border-t border-ink-muted/20 pt-6 text-small">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-muted">{t("addOns.seats")}</dt>
            <dd className="text-ink" dir="ltr">
              {formatEgp(seatsPiasters, locale)}
            </dd>
          </div>
          {live && live.addOnsPiasters > 0 && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-muted">{t("addOns.lineTotal", { count: slots.length })}</dt>
              <dd className="text-ink" dir="ltr">
                {formatEgp(live.addOnsPiasters, locale)}
              </dd>
            </div>
          )}
          {live && live.discountPiasters > 0 && (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-muted">{t("addOns.discount")}</dt>
              <dd className="font-semibold text-success" dir="ltr">
                −{formatEgp(live.discountPiasters, locale)}
              </dd>
            </div>
          )}
          {live ? (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-body font-semibold text-ink">{t("addOns.toPay")}</dt>
              <dd className="text-body font-semibold text-ink" dir="ltr">
                {formatEgp(live.totalPiasters, locale)}
              </dd>
            </div>
          ) : addOns.some((addOn) => !addOn.priced && (addOn.required || chosen.has(addOn.key))) ? (
            <p className="text-small text-ink-muted">{t("addOns.noRate")}</p>
          ) : (
            <p className="text-small text-ink-muted">{t("addOns.askNationalities")}</p>
          )}
        </dl>
      )}

      {formError && <Notice tone="error">{formError}</Notice>}

      <div className="flex flex-col gap-2">
        <Button
          type="submit"
          variant="primary"
          disabled={!ready || redirecting}
          pending={pending || redirecting}
          pendingLabel={t("payment.paying")}
        >
          <span dir="auto">
            {payLabel ? t("payment.pay", { amount: payLabel }) : t("payment.payPlain")}
          </span>
        </Button>
        <p className="text-small text-ink-muted">{t("payment.methods")}</p>
      </div>
    </form>
  );
}

function CancelReservation({
  reference,
  custom,
  onCancelled,
}: {
  reference: string;
  custom: boolean;
  onCancelled: () => void;
}) {
  const t = useTranslations("checkout");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(false);
  const [pending, startCancel] = useTransition();

  function cancel() {
    setError(false);
    startCancel(async () => {
      const result = await cancelReservation({ reference }).catch(() => null);
      if (!result || !result.ok) {
        setError(true);
        return;
      }
      // XPay already took the money: the booking is decided, show it instead.
      if (result.data.redirectTo) {
        window.location.assign(result.data.redirectTo);
        return;
      }
      onCancelled();
    });
  }

  if (!confirming) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="inline-flex min-h-11 items-center text-small font-semibold text-danger underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
        >
          {t("cancel.button")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border border-danger/30 bg-danger/5 p-4">
      <p className="text-small font-semibold text-ink">
        {custom ? t("custom.cancelConfirm") : t("cancel.confirm")}
      </p>
      {error && <Notice tone="error">{t("errors.cancel_failed")}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button
          variant="destructive"
          pending={pending}
          pendingLabel={t("cancel.cancelling")}
          onClick={cancel}
        >
          {t("cancel.yes")}
        </Button>
        <Button variant="secondary" disabled={pending} onClick={() => setConfirming(false)}>
          {custom ? t("custom.keep") : t("cancel.keep")}
        </Button>
      </div>
    </div>
  );
}
