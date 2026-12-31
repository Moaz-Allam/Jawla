import { createTranslator } from "next-intl";
import { brand } from "@/config/brand";
import {
  CAIRO_TIME_ZONE,
  formatDepartureDateTime,
  formatDepartureTime,
} from "@/lib/departures/time";
import { groupItinerary } from "@/lib/trips/content";
import { costName } from "@/lib/trips/display";
import { formatEgp, localeTag } from "@/lib/trips/format";
import type { ItineraryStep } from "@/lib/trips/schemas";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import {
  button,
  content,
  escapeHtml,
  heading,
  layout,
  list,
  paragraph,
  paragraphWithLink,
  row,
  table,
} from "./html";

// The four emails of spec 0004 (AC-24, AC-29, AC-34): tourist confirmation and refund notice in the
// booking's language, ops booking and ops alert in English. Pure functions of their data: the caller
// loads it. The ops emails take no tourist name, email, phone, or nationality (rule 3).

type Locale = "en" | "ar";

export type RenderedEmail = { subject: string; html: string; text: string };

export type MandatoryFee = {
  label: string;
  label_ar?: string;
  per: "person" | "booking";
  amountPiasters: number;
};

export type ConfirmationEmailData = {
  locale: Locale;
  reference: string;
  tripTitle: string;
  agencyName: string;
  departsAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  /** Spec 0032: the promo code and the EGP it took off, when the booking used one. */
  promo?: { code: string; discountPiasters: number } | null;
  /** Spec 0034: the add-ons bought, in the email's language, paid with the booking. */
  addOns?: readonly string[];
  /** Spec 0034: on a trip with both ways to join, a pickup from this hotel replaces the meeting point. */
  hotelPickup?: string | null;
  /** Spec 0035: the city the travelers start from, on a trip that leaves from several. */
  startsFrom?: string | null;
  pickupArea: string | null;
  pickupInstructions: string | null;
  itinerary: readonly ItineraryStep[];
  /** Spec 0031: what to bring, in the email's language; empty for a trip from before the form. */
  bring?: readonly string[];
  mandatoryFees: readonly MandatoryFee[];
  freeCancellationHours: number;
  bookingUrl: string;
  supportUrl: string | null;
  /** Spec 0012 AC-13: `/<locale>/bookings`, where the tourist signs in with this email. */
  myBookingsUrl: string;
  /**
   * Spec 0020 AC-1: "Sign in and save my details", good once for `hours` after sending. Left out,
   * the email has no such button.
   */
  signIn?: { url: string; hours: number } | null;
};

/** Spec 0012 AC-4: the tourist sign in email (code and one tap link). */
export type TouristSignInEmailData = {
  locale: Locale;
  /** The 8 digit code from Supabase Auth; the only way in (spec 0021: no link). */
  code: string;
};

export type RefundEmailData = {
  /** `unconfirmed`: the booking could not be confirmed (AC-24); `duplicate`: a second payment for a
   * confirmed booking (AC-26), the booking stays confirmed. */
  kind?: "unconfirmed" | "duplicate";
  locale: Locale;
  reference: string;
  tripTitle: string;
  departsAt: string;
  refund: { amountPiasters: number; currency: string };
  bookingUrl: string;
  supportUrl: string | null;
};

export type OpsBookingEmailData = {
  reference: string;
  tripTitle: string;
  departsAt: string;
  adults: number;
  children: number;
  totalPiasters: number;
  /** Spec 0032: Leal pays this discount to the agency on top of the total. */
  promo?: { code: string; discountPiasters: number } | null;
  tripHidden: boolean;
  adminUrl: string;
};

export type OpsAlertReason =
  | "refund_started"
  | "refund_failed"
  | "refund_stuck"
  | "paid_without_amount"
  // spec 0009 AC-7: a booking refunded after its agency was paid; the money is recovered by hand
  | "refunded_after_payout"
  // spec 0019 AC-15: a tourist asked to cancel; an admin confirms or declines in Admin
  | "cancellation_requested"
  // spec 0022: a new review, shown at once; the detail is its stars ("4 stars", never its text or
  // name); an edit of one, and an agency's reply or its edit (no detail: an admin reads it in Admin)
  | "review_posted"
  | "review_edited"
  | "review_reply_saved"
  // owner 2026-12-11: a departure with this confirmed booking was cancelled; an admin refunds it
  | "departure_cancelled";

export type OpsAlertEmailData = {
  reason: OpsAlertReason;
  reference: string;
  /** A code such as `seats_unavailable` or a provider error code; never personal data. */
  detail: string | null;
  amount: { amountPiasters: number; currency: string } | null;
  adminUrl: string | null;
};

function translator(locale: Locale) {
  return createTranslator({ locale, messages: locale === "ar" ? ar : en, namespace: "email" });
}

const opsT = createTranslator({ locale: "en", messages: en, namespace: "admin.emails" });

/** Minor units in any currency, for the page language (EGP has no decimals shown, like the pages). */
function formatMoney(amount: { amountPiasters: number; currency: string }, locale: Locale): string {
  if (amount.currency === "EGP") return formatEgp(amount.amountPiasters, locale);
  return new Intl.NumberFormat(localeTag(locale), {
    style: "currency",
    currency: amount.currency,
  }).format(amount.amountPiasters / 100);
}

/** "Fri 16 Oct 2026" in Cairo, for subjects and the date line. */
function departureDate(instant: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    timeZone: CAIRO_TIME_ZONE,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(instant));
}

function travelersLine(
  t: ReturnType<typeof translator>,
  locale: Locale,
  adults: number,
  children: number,
) {
  const number = (value: number) => new Intl.NumberFormat(localeTag(locale)).format(value);
  const parts = [t("adults", { count: adults, number: number(adults) })];
  if (children > 0) parts.push(t("children", { count: children, number: number(children) }));
  return parts.join(locale === "ar" ? "، " : ", ");
}

function supportLine(t: ReturnType<typeof translator>, supportUrl: string | null) {
  return supportUrl ? t("support", { url: supportUrl }) : t("supportSoon");
}

export function confirmationEmail(data: ConfirmationEmailData): RenderedEmail {
  const t = translator(data.locale);
  const date = departureDate(data.departsAt, data.locale);
  const when = t("dateTime", { date, time: formatDepartureTime(data.departsAt, data.locale) });
  const travelers = travelersLine(t, data.locale, data.adults, data.children);
  const total = formatEgp(data.totalPiasters, data.locale);
  const promoLine = data.promo
    ? t("confirmation.promoValue", {
        code: data.promo.code,
        amount: formatEgp(data.promo.discountPiasters, data.locale),
      })
    : null;
  const subject = t("confirmation.subject", {
    trip: data.tripTitle,
    date,
    reference: data.reference,
  });

  const fees = data.mandatoryFees.map((fee) => {
    const amount = formatEgp(fee.amountPiasters, data.locale);
    const unit =
      fee.per === "person"
        ? t("confirmation.perPerson", { amount })
        : t("confirmation.perBooking", { amount });
    return { label: costName(fee, data.locale).children, unit };
  });

  const itinerary = groupItinerary(data.itinerary);
  const stepText = (step: ItineraryStep) => [step.time, step.title].filter(Boolean).join(" · ");
  const bring = data.bring ?? [];
  const addOns = data.addOns ?? [];
  const itineraryText: string[] = [];
  const itineraryHtml: string[] = [];
  if (itinerary.undated.length > 0) {
    itineraryText.push(
      ...itinerary.undated.map((s) => `- ${stepText(s)}${s.details ? `: ${s.details}` : ""}`),
    );
    itineraryHtml.push(
      list(
        itinerary.undated.map(
          (s) => `${content(stepText(s))}${s.details ? `<br>${content(s.details)}` : ""}`,
        ),
      ),
    );
  }
  for (const day of itinerary.days) {
    const label = t("confirmation.day", { day: day.day });
    itineraryText.push(
      label,
      ...day.steps.map((s) => `- ${stepText(s)}${s.details ? `: ${s.details}` : ""}`),
    );
    itineraryHtml.push(
      paragraph(label),
      list(
        day.steps.map(
          (s) => `${content(stepText(s))}${s.details ? `<br>${content(s.details)}` : ""}`,
        ),
      ),
    );
  }

  const cancellation = [
    t("confirmation.cancellationFree", { hours: data.freeCancellationHours }),
    t("confirmation.cancellationLate", { hours: data.freeCancellationHours }),
    t("confirmation.cancellationAgency"),
  ];
  const support = supportLine(t, data.supportUrl);
  const signInNote = data.signIn
    ? t("confirmation.signInNote", { brand: brand.name[data.locale], hours: data.signIn.hours })
    : null;

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(t("confirmation.title"))}</h1>`,
    paragraph(t("confirmation.intro")),
    table([
      row(t("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(t("trip"), content(data.tripTitle)),
      row(t("agency"), content(data.agencyName)),
      row(t("date"), escapeHtml(when)),
      row(t("travelers"), escapeHtml(travelers)),
      ...(addOns.length > 0 ? [row(t("confirmation.addOns"), content(addOns.join(", ")))] : []),
      ...(promoLine ? [row(t("confirmation.promo"), escapeHtml(promoLine))] : []),
      row(t("confirmation.totalPaid"), `<strong>${escapeHtml(total)}</strong>`),
    ]),
    button(t("viewBooking"), data.bookingUrl),
    paragraph(t("confirmation.linkNote"), true),
    ...(signInNote && data.signIn
      ? [button(t("confirmation.signInButton"), data.signIn.url), paragraph(signInNote, true)]
      : []),
    paragraphWithLink(
      t("confirmation.myBookings", { url: data.myBookingsUrl }),
      data.myBookingsUrl,
      true,
    ),
    heading(t("confirmation.pickupTitle")),
    table([
      ...(data.startsFrom ? [row(t("confirmation.startsFrom"), content(data.startsFrom))] : []),
      ...(data.hotelPickup
        ? [row(t("confirmation.hotelPickup"), content(data.hotelPickup))]
        : data.pickupArea
          ? [row(t("confirmation.pickupArea"), content(data.pickupArea))]
          : []),
      ...(data.pickupInstructions
        ? [row(t("confirmation.pickupInstructions"), content(data.pickupInstructions))]
        : []),
    ]),
    paragraph(t("confirmation.pickupTime")),
    ...(bring.length > 0
      ? [heading(t("confirmation.bringTitle")), list(bring.map(escapeHtml))]
      : []),
    ...(itineraryHtml.length > 0
      ? [heading(t("confirmation.itineraryTitle")), ...itineraryHtml]
      : []),
    ...(fees.length > 0
      ? [
          heading(t("confirmation.feesTitle")),
          paragraph(t("confirmation.feesIntro"), true),
          list(fees.map((fee) => `${content(fee.label)}: ${escapeHtml(fee.unit)}`)),
        ]
      : []),
    heading(t("confirmation.cancellationTitle")),
    list(cancellation.map(escapeHtml)),
    paragraph(support),
  ].join("");

  const text = [
    t("confirmation.title"),
    t("confirmation.intro"),
    "",
    `${t("reference")}: ${data.reference}`,
    `${t("trip")}: ${data.tripTitle}`,
    `${t("agency")}: ${data.agencyName}`,
    `${t("date")}: ${when}`,
    `${t("travelers")}: ${travelers}`,
    ...(addOns.length > 0 ? [`${t("confirmation.addOns")}: ${addOns.join(", ")}`] : []),
    ...(promoLine ? [`${t("confirmation.promo")}: ${promoLine}`] : []),
    `${t("confirmation.totalPaid")}: ${total}`,
    "",
    `${t("viewBooking")}: ${data.bookingUrl}`,
    t("confirmation.linkNote"),
    ...(signInNote && data.signIn
      ? ["", `${t("confirmation.signInButton")}: ${data.signIn.url}`, signInNote, ""]
      : []),
    t("confirmation.myBookings", { url: data.myBookingsUrl }),
    "",
    t("confirmation.pickupTitle"),
    ...(data.startsFrom ? [`${t("confirmation.startsFrom")}: ${data.startsFrom}`] : []),
    ...(data.hotelPickup
      ? [`${t("confirmation.hotelPickup")}: ${data.hotelPickup}`]
      : data.pickupArea
        ? [`${t("confirmation.pickupArea")}: ${data.pickupArea}`]
        : []),
    ...(data.pickupInstructions
      ? [`${t("confirmation.pickupInstructions")}: ${data.pickupInstructions}`]
      : []),
    t("confirmation.pickupTime"),
    ...(bring.length > 0
      ? ["", t("confirmation.bringTitle"), ...bring.map((line) => `- ${line}`)]
      : []),
    ...(itineraryText.length > 0 ? ["", t("confirmation.itineraryTitle"), ...itineraryText] : []),
    ...(fees.length > 0
      ? [
          "",
          t("confirmation.feesTitle"),
          t("confirmation.feesIntro"),
          ...fees.map((f) => `- ${f.label}: ${f.unit}`),
        ]
      : []),
    "",
    t("confirmation.cancellationTitle"),
    ...cancellation.map((line) => `- ${line}`),
    "",
    support,
    "",
    t("footer", { brand: brand.name[data.locale] }),
  ].join("\n");

  return {
    subject,
    html: layout({
      locale: data.locale,
      title: subject,
      brand: brand.name[data.locale],
      bodyHtml,
      footer: t("footer", { brand: brand.name[data.locale] }),
    }),
    text,
  };
}

/**
 * Spec 0012 AC-4: the tourist's sign in email, in the page's language (Arabic right to left), HTML and
 * plain text, every value escaped (rule 11). The code shows left to right in both languages.
 */
export function touristSignInEmail(data: TouristSignInEmailData): RenderedEmail {
  const t = createTranslator({
    locale: data.locale,
    messages: data.locale === "ar" ? ar : en,
    namespace: "touristSignInEmail",
  });
  const brandName = brand.name[data.locale];
  const subject = t("subject", { brand: brandName });
  const footer = t("footer", { brand: brandName });

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(t("title"))}</h1>`,
    paragraph(t("intro", { brand: brandName })),
    `<p dir="ltr" style="margin:8px 0 16px;color:#20262d;font-size:30px;font-weight:700;letter-spacing:6px;font-family:Arial,Helvetica,sans-serif">${escapeHtml(data.code)}</p>`,
    paragraph(t("validity"), true),
    paragraph(t("ignore"), true),
  ].join("");

  const text = [
    t("title"),
    t("intro", { brand: brandName }),
    "",
    data.code,
    "",
    t("validity"),
    t("ignore"),
    "",
    footer,
  ].join("\n");

  return {
    subject,
    html: layout({ locale: data.locale, title: subject, brand: brandName, bodyHtml, footer }),
    text,
  };
}

export function refundEmail(data: RefundEmailData): RenderedEmail {
  const t = translator(data.locale);
  const amount = formatMoney(data.refund, data.locale);
  const duplicate = data.kind === "duplicate";
  const subject = duplicate
    ? t("duplicateRefund.subject", { reference: data.reference })
    : t("refund.subject", { reference: data.reference });
  const title = duplicate ? t("duplicateRefund.title") : t("refund.title");
  const body = duplicate
    ? t("duplicateRefund.body", { reference: data.reference, amount })
    : t("refund.body", { amount });
  const closing = duplicate ? null : t("refund.sorry");
  const when = t("dateTime", {
    date: departureDate(data.departsAt, data.locale),
    time: formatDepartureTime(data.departsAt, data.locale),
  });
  const support = supportLine(t, data.supportUrl);

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(title)}</h1>`,
    paragraph(body),
    ...(closing ? [paragraph(closing)] : []),
    table([
      row(t("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(t("trip"), content(data.tripTitle)),
      row(t("date"), escapeHtml(when)),
    ]),
    button(t("viewBooking"), data.bookingUrl),
    paragraph(support),
  ].join("");

  const text = [
    title,
    body,
    ...(closing ? [closing] : []),
    "",
    `${t("reference")}: ${data.reference}`,
    `${t("trip")}: ${data.tripTitle}`,
    `${t("date")}: ${when}`,
    "",
    `${t("viewBooking")}: ${data.bookingUrl}`,
    support,
    "",
    t("footer", { brand: brand.name[data.locale] }),
  ].join("\n");

  return {
    subject,
    html: layout({
      locale: data.locale,
      title: subject,
      brand: brand.name[data.locale],
      bodyHtml,
      footer: t("footer", { brand: brand.name[data.locale] }),
    }),
    text,
  };
}

export function opsBookingEmail(data: OpsBookingEmailData): RenderedEmail {
  const date = departureDate(data.departsAt, "en");
  const departure = `${formatDepartureDateTime(data.departsAt)} (Egypt time)`;
  const subject =
    (data.tripHidden ? opsT("hiddenPrefix") : "") +
    opsT("bookingSubject", { reference: data.reference, trip: data.tripTitle, date });
  const travelers = opsT("travelersValue", { adults: data.adults, children: data.children });
  const total = formatEgp(data.totalPiasters, "en");
  const opsPromo = data.promo
    ? opsT("promoValue", {
        code: data.promo.code,
        amount: formatEgp(data.promo.discountPiasters, "en"),
      })
    : null;
  const warning = data.tripHidden ? opsT("hiddenWarning", { reference: data.reference }) : null;
  const footer = opsT("footer", { brand: brand.name.en });

  const bodyHtml = [
    ...(warning
      ? [`<p style="margin:0 0 12px;color:#9b1c1c;font-weight:700">${escapeHtml(warning)}</p>`]
      : []),
    paragraph(opsT("bookingIntro")),
    table([
      row(opsT("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(opsT("trip"), content(data.tripTitle)),
      row(opsT("departure"), escapeHtml(departure)),
      row(opsT("travelers"), escapeHtml(travelers)),
      row(opsT("total"), escapeHtml(total)),
      ...(opsPromo ? [row(opsT("promo"), escapeHtml(opsPromo))] : []),
    ]),
    button(opsT("openAdmin"), data.adminUrl),
  ].join("");

  const text = [
    ...(warning ? [warning, ""] : []),
    opsT("bookingIntro"),
    `${opsT("reference")}: ${data.reference}`,
    `${opsT("trip")}: ${data.tripTitle}`,
    `${opsT("departure")}: ${departure}`,
    `${opsT("travelers")}: ${travelers}`,
    `${opsT("total")}: ${total}`,
    ...(opsPromo ? [`${opsT("promo")}: ${opsPromo}`] : []),
    "",
    `${opsT("openAdmin")}: ${data.adminUrl}`,
    "",
    footer,
  ].join("\n");

  return {
    subject,
    html: layout({ locale: "en", title: subject, brand: brand.name.en, bodyHtml, footer }),
    text,
  };
}

/** AC-30: the recheck tells the team when it changed anything (counts only). */
export function opsRecheckEmail(data: { changes: Record<string, number> }): RenderedEmail {
  const entries = Object.entries(data.changes).filter(([, n]) => n > 0);
  const count = entries.reduce((sum, [, n]) => sum + n, 0);
  const details = entries.map(([kind, n]) => `${kind.replaceAll("_", " ")} ${n}`).join(", ");
  const subject = opsT("recheckSubject", { count });
  const body = opsT("recheckBody", { count, details });
  const footer = opsT("footer", { brand: brand.name.en });
  return {
    subject,
    html: layout({
      locale: "en",
      title: subject,
      brand: brand.name.en,
      bodyHtml: paragraph(body),
      footer,
    }),
    text: [body, "", footer].join("\n"),
  };
}

/** Spec 0028: an agency replaced its payout details. The number itself is only shown in Admin. */
export function opsPayoutChangedEmail(data: {
  agencyName: string;
  adminUrl: string;
}): RenderedEmail {
  const subject = opsT("payoutChangedSubject", { agency: data.agencyName });
  const body = opsT("payoutChangedBody", { agency: data.agencyName, brand: brand.name.en });
  const footer = opsT("footer", { brand: brand.name.en });
  return {
    subject,
    html: layout({
      locale: "en",
      title: subject,
      brand: brand.name.en,
      bodyHtml: paragraph(body) + button(opsT("payoutChangedOpen"), data.adminUrl),
      footer,
    }),
    text: [body, "", `${opsT("payoutChangedOpen")}: ${data.adminUrl}`, "", footer].join("\n"),
  };
}

export function opsAlertEmail(data: OpsAlertEmailData): RenderedEmail {
  const detail = data.detail ?? "unknown";
  const amount = data.amount ? formatMoney(data.amount, "en") : "the captured amount";
  const subject = opsT("alertSubject", {
    reference: data.reference,
    reason: opsT(`alertReason.${data.reason}`, { detail }),
  });
  const body = opsT(`alertBody.${data.reason}`, { reference: data.reference, detail, amount });
  const footer = opsT("footer", { brand: brand.name.en });

  const bodyHtml = [
    paragraph(body),
    ...(data.adminUrl ? [button(opsT("openAdmin"), data.adminUrl)] : []),
  ].join("");
  const text = [
    body,
    ...(data.adminUrl ? ["", `${opsT("openAdmin")}: ${data.adminUrl}`] : []),
    "",
    footer,
  ].join("\n");

  return {
    subject,
    html: layout({ locale: "en", title: subject, brand: brand.name.en, bodyHtml, footer }),
    text,
  };
}

export type CancellationEmailData = {
  locale: Locale;
  reference: string;
  tripTitle: string;
  departsAt: string;
  /** Who cancelled (spec 0009 AC-13): the tourist, the agency, or Leal. */
  by: "customer" | "agency" | "admin";
  refund:
    | { kind: "full"; amount: { amountPiasters: number; currency: string }; days: number }
    | { kind: "none"; hours: number }
    | { kind: "already" };
  bookingUrl: string;
  supportUrl: string | null;
};

/** Spec 0009 AC-13: a cancel made by an admin for the tourist, the agency, or Leal. */
export function cancellationEmail(data: CancellationEmailData): RenderedEmail {
  const t = translator(data.locale);
  const subject = t("cancellation.subject", { reference: data.reference });
  const title = t("cancellation.title");
  const by = t(`cancellation.by.${data.by}`, { brand: brand.name[data.locale] });
  const refundLine =
    data.refund.kind === "full"
      ? t("cancellation.refundFull", {
          amount: formatMoney(data.refund.amount, data.locale),
          days: new Intl.NumberFormat(localeTag(data.locale)).format(data.refund.days),
        })
      : data.refund.kind === "already"
        ? t("cancellation.refundAlready")
        : t("cancellation.refundNone", {
            hours: new Intl.NumberFormat(localeTag(data.locale)).format(data.refund.hours),
          });
  const when = t("dateTime", {
    date: departureDate(data.departsAt, data.locale),
    time: formatDepartureTime(data.departsAt, data.locale),
  });
  const support = supportLine(t, data.supportUrl);

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(title)}</h1>`,
    paragraph(by),
    paragraph(refundLine),
    table([
      row(t("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(t("trip"), content(data.tripTitle)),
      row(t("date"), escapeHtml(when)),
    ]),
    button(t("viewBooking"), data.bookingUrl),
    paragraph(support),
  ].join("");

  const text = [
    title,
    by,
    refundLine,
    "",
    `${t("reference")}: ${data.reference}`,
    `${t("trip")}: ${data.tripTitle}`,
    `${t("date")}: ${when}`,
    "",
    `${t("viewBooking")}: ${data.bookingUrl}`,
    support,
    "",
    t("footer", { brand: brand.name[data.locale] }),
  ].join("\n");

  return {
    subject,
    html: layout({
      locale: data.locale,
      title: subject,
      brand: brand.name[data.locale],
      bodyHtml,
      footer: t("footer", { brand: brand.name[data.locale] }),
    }),
    text,
  };
}

export type CancellationRequestEmailData = {
  locale: Locale;
  reference: string;
  tripTitle: string;
  departsAt: string;
  bookingUrl: string;
  supportUrl: string | null;
};

/**
 * Spec 0019 (owner 2026-12-10, security review guardrail): a cancellation request sent with the
 * booking link, which works for anyone the email was forwarded to, is told to the booking's own
 * address so a payer who did not ask can tell the team. Never carries the request's reason: that
 * text comes from whoever held the link.
 */
export function cancellationRequestEmail(data: CancellationRequestEmailData): RenderedEmail {
  const t = translator(data.locale);
  const subject = t("cancellationRequest.subject", { reference: data.reference });
  const title = t("cancellationRequest.title");
  const body = t("cancellationRequest.body");
  const ifYou = t("cancellationRequest.ifYou");
  const ifNot = data.supportUrl
    ? t("cancellationRequest.ifNot", { url: data.supportUrl })
    : t("cancellationRequest.ifNotNoSupport");
  const when = t("dateTime", {
    date: departureDate(data.departsAt, data.locale),
    time: formatDepartureTime(data.departsAt, data.locale),
  });

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(title)}</h1>`,
    paragraph(body),
    table([
      row(t("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(t("trip"), content(data.tripTitle)),
      row(t("date"), escapeHtml(when)),
    ]),
    paragraph(ifYou),
    data.supportUrl ? paragraphWithLink(ifNot, data.supportUrl) : paragraph(ifNot),
    button(t("viewBooking"), data.bookingUrl),
  ].join("");

  const text = [
    title,
    body,
    "",
    `${t("reference")}: ${data.reference}`,
    `${t("trip")}: ${data.tripTitle}`,
    `${t("date")}: ${when}`,
    "",
    ifYou,
    ifNot,
    "",
    `${t("viewBooking")}: ${data.bookingUrl}`,
    "",
    t("footer", { brand: brand.name[data.locale] }),
  ].join("\n");

  return {
    subject,
    html: layout({
      locale: data.locale,
      title: subject,
      brand: brand.name[data.locale],
      bodyHtml,
      footer: t("footer", { brand: brand.name[data.locale] }),
    }),
    text,
  };
}

export type ReviewRequestEmailData = {
  locale: Locale;
  reference: string;
  /** The trip title in the booking's language (the Arabic one where the agency set it). */
  tripTitle: string;
  /** The booking link, opening at the review card. */
  reviewUrl: string;
};

/**
 * Spec 0022 AC-5: the one "How was your trip?" email after a completed trip, in the booking's
 * language, with one button to the booking page's review card. Every value escaped (rule 11).
 */
export function reviewRequestEmail(data: ReviewRequestEmailData): RenderedEmail {
  const t = translator(data.locale);
  const brandName = brand.name[data.locale];
  const subject = t("reviewRequest.subject", { trip: data.tripTitle });
  const title = t("reviewRequest.title");
  const body = t("reviewRequest.body", { brand: brandName });
  const onlyOnce = t("reviewRequest.onlyOnce");
  const footer = t("footer", { brand: brandName });

  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(title)}</h1>`,
    paragraph(body),
    table([
      row(t("reference"), `<strong>${escapeHtml(data.reference)}</strong>`),
      row(t("trip"), `<span dir="auto">${escapeHtml(data.tripTitle)}</span>`),
    ]),
    button(t("reviewRequest.button"), data.reviewUrl),
    paragraph(onlyOnce),
  ].join("");

  const text = [
    title,
    body,
    "",
    `${t("reference")}: ${data.reference}`,
    `${t("trip")}: ${data.tripTitle}`,
    "",
    `${t("reviewRequest.button")}: ${data.reviewUrl}`,
    "",
    onlyOnce,
    "",
    footer,
  ].join("\n");

  return {
    subject,
    html: layout({ locale: data.locale, title: subject, brand: brandName, bodyHtml, footer }),
    text,
  };
}
