import { createTranslator } from "next-intl";
import { brand } from "@/config/brand";
import { platform } from "@/config/platform";
import { formatDepartureDateTime, formatTripDate } from "@/lib/departures/time";
import { formatEgp, formatNumber, localeTag } from "@/lib/trips/format";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { button, escapeHtml, heading, layout, list, paragraph, row, table } from "./html";
import type { RenderedEmail } from "./templates";

// The emails of custom trips (spec 0033 AC-22, AC-23). Emails to agencies carry English and Arabic in one
// email, because no agency language is stored (AC-26); a traveler's email is in the language of their
// request. Pure functions of their data. Agency emails never name the traveler and only count what the
// traveler typed (rule 3): the portal shows it.

type Locale = "en" | "ar";
type Text = Record<Locale, string>;

/** One request as an agency's email tells it. */
export type CustomRequestBrief = {
  tripDate: string;
  flexible: boolean;
  nights: number;
  groupType: "family" | "youth" | "couple" | "solo" | "friends";
  adults: number;
  childAges: readonly number[];
  /** Empty: the traveler is open to suggestions. */
  places: readonly Text[];
  activities: readonly Text[];
  ownCount: number;
  closesAt: string;
  url: Text;
};

type Part = { title: string; html: string[]; text: string[] };

const messages = { en, ar };
const translator = (locale: Locale) =>
  createTranslator({ locale, messages: messages[locale], namespace: "customTripEmail" });

const joined = (items: readonly string[], locale: Locale) =>
  new Intl.ListFormat(localeTag(locale), { style: "long", type: "conjunction" }).format(items);

function people(adults: number, children: number, locale: Locale): string {
  const t = createTranslator({
    locale,
    messages: messages[locale],
    namespace: "checkout.summary",
  });
  const count = (key: "adults" | "children", value: number) =>
    t(key, { count: value, number: formatNumber(value, locale) });
  return [count("adults", adults), ...(children > 0 ? [count("children", children)] : [])].join(
    " · ",
  );
}

function requestWords(request: CustomRequestBrief, locale: Locale) {
  const t = createTranslator({ locale, messages: messages[locale], namespace: "customTrips" });
  const email = translator(locale);
  const number = (value: number) => formatNumber(value, locale);
  const ages = [...request.childAges].sort((a, b) => a - b).map(number);
  return {
    places:
      request.places.length > 0
        ? joined(
            request.places.map((place) => place[locale]),
            locale,
          )
        : t("facts.anyPlace"),
    date: formatTripDate(request.tripDate, locale),
    flexible: request.flexible
      ? email("flexible", { days: platform.customTrips.flexibleDays })
      : null,
    length:
      request.nights === 0
        ? t("form.sameDay")
        : t("form.nights", { count: request.nights, number: number(request.nights) }),
    group: t(`group.${request.groupType}`),
    people: people(request.adults, ages.length, locale),
    ages:
      ages.length > 0 ? t("facts.ages", { count: ages.length, ages: joined(ages, locale) }) : null,
    activities: [
      ...request.activities.map((activity) => activity[locale]),
      ...(request.ownCount > 0
        ? [email("own", { count: request.ownCount, number: number(request.ownCount) })]
        : []),
    ].join(" · "),
    closes: `${formatDepartureDateTime(request.closesAt, locale)} (${t("request.egyptTime")})`,
    labels: {
      places: t("facts.places"),
      date: t("facts.date"),
      length: t("facts.length"),
      who: t("facts.who"),
      activities: t("facts.activities"),
      closes: email("closes"),
    },
  };
}

/** Rows of label and value, for both versions of an email. */
function facts(rows: [label: string, value: string | null][]): Pick<Part, "html" | "text"> {
  const shown = rows.filter((item): item is [string, string] => Boolean(item[1]));
  return {
    html: [table(shown.map(([label, value]) => row(label, escapeHtml(value))))],
    text: shown.map(([label, value]) => `${label}: ${value}`),
  };
}

const title = (text: string) =>
  `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(text)}</h1>`;

/** One email in English, then in Arabic, right to left. */
function bothLanguages(subject: string, part: (locale: Locale) => Part): RenderedEmail {
  const parts = { en: part("en"), ar: part("ar") };
  const footer = (locale: Locale) =>
    translator(locale)("agencyFooter", { brand: brand.name[locale] });
  const body = (locale: Locale) => [title(parts[locale].title), ...parts[locale].html].join("");
  return {
    subject,
    html: layout({
      locale: "en",
      title: subject,
      brand: brand.name.en,
      bodyHtml: `${body("en")}<div lang="ar" dir="rtl" style="margin-top:28px;padding-top:24px;border-top:1px solid #e7d8be;text-align:right">${body("ar")}${paragraph(footer("ar"), true)}</div>`,
      footer: footer("en"),
    }),
    text: [
      parts.en.title,
      ...parts.en.text,
      "",
      footer("en"),
      "",
      "",
      parts.ar.title,
      ...parts.ar.text,
      "",
      footer("ar"),
    ].join("\n"),
  };
}

/** The same subject line for every agency email: both languages, short enough for a phone. */
const bothSubjects = (text: (locale: Locale) => string) => `${text("en")} | ${text("ar")}`;

/** AC-22: a new request, to one agency that works in its places. */
export function customRequestEmail(request: CustomRequestBrief): RenderedEmail {
  return bothLanguages(
    bothSubjects((locale) => translator(locale)("request.subject")),
    (locale) => {
      const t = translator(locale);
      const w = requestWords(request, locale);
      const intro = t("request.intro");
      const told = facts([
        [w.labels.places, w.places],
        [w.labels.date, w.flexible ? `${w.date} (${w.flexible})` : w.date],
        [w.labels.length, w.length],
        [w.labels.who, [w.group, w.people, w.ages].filter(Boolean).join(" · ")],
        [w.labels.activities, w.activities],
        [w.labels.closes, w.closes],
      ]);
      return {
        title: t("request.title"),
        html: [
          paragraph(intro),
          ...told.html,
          button(t("request.button"), request.url[locale]),
          paragraph(t("identity"), true),
        ],
        text: [intro, "", ...told.text, "", request.url[locale], "", t("identity")],
      };
    },
  );
}

/** AC-22: the requests an agency was not told about at once, one line each. */
export function customRequestsSummaryEmail(data: {
  requests: readonly CustomRequestBrief[];
  portalUrl: Text;
}): RenderedEmail {
  const count = data.requests.length;
  return bothLanguages(
    bothSubjects((locale) => translator(locale)("summary.subject")),
    (locale) => {
      const t = translator(locale);
      const intro = t("summary.intro");
      const lines = data.requests.map((request) => {
        const w = requestWords(request, locale);
        return {
          url: request.url[locale],
          name: w.places,
          rest: `${w.date} · ${w.length} · ${w.group}, ${w.people} · ${w.labels.closes} ${w.closes}`,
        };
      });
      return {
        title: t("summary.title", { count, number: formatNumber(count, locale) }),
        html: [
          paragraph(intro),
          list(
            lines.map(
              (line) =>
                `<a href="${escapeHtml(line.url)}" style="color:#163b5c;font-weight:600">${escapeHtml(line.name)}</a><br>${escapeHtml(line.rest)}`,
            ),
          ),
          button(t("summary.button"), data.portalUrl[locale]),
        ],
        text: [
          intro,
          "",
          ...lines.map((line) => `- ${line.name} · ${line.rest}\n  ${line.url}`),
          "",
          data.portalUrl[locale],
        ],
      };
    },
  );
}

export type CustomTripBookedEmailData = {
  reference: string;
  tripTitle: Text;
  departsAt: string;
  adults: number;
  children: number;
  /** What the agency's price came to; a promo code never lowers it (spec 0032). */
  totalPiasters: number;
  url: Text;
};

/** AC-22: an offer was booked and paid, to its agency. No name, email, or phone (rule 3). */
export function customTripBookedEmail(data: CustomTripBookedEmailData): RenderedEmail {
  return bothLanguages(
    bothSubjects((locale) => translator(locale)("booked.subject", { reference: data.reference })),
    (locale) => {
      const t = translator(locale);
      const intro = t("booked.intro");
      const told = facts([
        [t("booked.reference"), data.reference],
        [t("booked.trip"), data.tripTitle[locale]],
        [t("booked.leaves"), formatDepartureDateTime(data.departsAt, locale)],
        [t("booked.who"), people(data.adults, data.children, locale)],
        [t("booked.total"), formatEgp(data.totalPiasters, locale)],
      ]);
      const where = t("booked.where");
      return {
        title: t("booked.title"),
        html: [
          paragraph(intro),
          ...told.html,
          paragraph(where),
          button(t("booked.button"), data.url[locale]),
        ],
        text: [intro, "", ...told.text, "", where, data.url[locale]],
      };
    },
  );
}

export type CustomOffersEmailData = {
  locale: Locale;
  offers: readonly {
    agencyName: string;
    changed: boolean;
    totalPiasters: number;
    /** The day of the offer, which may differ from the one asked for. */
    date: string;
  }[];
  url: string;
};

/** AC-23: the traveler's new and changed offers since the last email. */
export function customOffersEmail(data: CustomOffersEmailData): RenderedEmail {
  const { locale } = data;
  const t = translator(locale);
  const brandName = brand.name[locale];
  const count = data.offers.length;
  const number = formatNumber(count, locale);
  const changedOnly = data.offers.every((offer) => offer.changed);
  const subject = t(changedOnly ? "offers.subjectChanged" : "offers.subject", { count, number });
  const intro = t("offers.intro", { brand: brandName });
  const footer = t("travelerFooter", { brand: brandName });
  const lines = data.offers.map((offer) => ({
    agency: offer.agencyName,
    state: t(offer.changed ? "offers.changed" : "offers.new"),
    rest: `${t("offers.total", { amount: formatEgp(offer.totalPiasters, locale) })} · ${formatTripDate(offer.date, locale)}`,
  }));
  return {
    subject,
    html: layout({
      locale,
      title: subject,
      brand: brandName,
      bodyHtml: [
        title(subject),
        paragraph(intro),
        ...lines.map(
          (line) =>
            `${heading(line.agency)}<p style="margin:0 0 12px;color:#20262d;font-size:15px;line-height:1.5">${escapeHtml(line.state)}<br>${escapeHtml(line.rest)}</p>`,
        ),
        button(t("offers.button"), data.url),
      ].join(""),
      footer,
    }),
    text: [
      subject,
      intro,
      "",
      ...lines.map((line) => `- ${line.agency} (${line.state}): ${line.rest}`),
      "",
      data.url,
      "",
      footer,
    ].join("\n"),
  };
}
