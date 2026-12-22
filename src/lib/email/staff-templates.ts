import { createTranslator } from "next-intl";
import { brand } from "@/config/brand";
import { localeTag } from "@/lib/trips/format";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import type { RenderedEmail } from "./templates";
import { button, escapeHtml, layout, paragraph } from "./html";

// Spec 0023: the staff sign in emails (password reset link, new device, sign in locked), in the
// language of the page the staff member used. Pure functions of their data; they name no other
// person and carry no password, code, or device id.

type Locale = "en" | "ar";

function translator(locale: Locale) {
  return createTranslator({
    locale,
    messages: locale === "ar" ? ar : en,
    namespace: "staffEmail",
  });
}

function render(
  locale: Locale,
  subject: string,
  footer: string,
  parts: { title: string; html: string[]; text: string[] },
): RenderedEmail {
  const brandName = brand.name[locale];
  const bodyHtml = [
    `<h1 style="margin:0 0 8px;font-size:22px;color:#20262d">${escapeHtml(parts.title)}</h1>`,
    ...parts.html,
  ].join("");
  return {
    subject,
    html: layout({ locale, title: subject, brand: brandName, bodyHtml, footer }),
    text: [parts.title, ...parts.text, "", footer].join("\n"),
  };
}

/** When something happened, in Cairo time, as the staff member reads dates. */
function when(instant: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  }).format(instant);
}

export type StaffResetEmailData = { locale: Locale; resetUrl: string; minutes: number };

/** AC-5: the reset link. It sets a password only; the authenticator still follows at sign in. */
export function staffResetEmail(data: StaffResetEmailData): RenderedEmail {
  const t = translator(data.locale);
  const brandName = brand.name[data.locale];
  const subject = t("reset.subject", { brand: brandName });
  const title = t("reset.title");
  const intro = t("reset.intro", { brand: brandName });
  const validity = t("reset.validity", { minutes: data.minutes });
  const ignore = t("reset.ignore");
  return render(data.locale, subject, t("footer", { brand: brandName }), {
    title,
    html: [
      paragraph(intro),
      button(t("reset.button"), data.resetUrl),
      paragraph(validity, true),
      paragraph(ignore, true),
    ],
    text: [intro, "", data.resetUrl, "", validity, ignore],
  });
}

export type StaffNewDeviceEmailData = {
  locale: Locale;
  at: Date;
  browser: string | null;
  system: string | null;
  resetUrl: string;
};

/** AC-9: a sign in from a device this login never used before. */
export function staffNewDeviceEmail(data: StaffNewDeviceEmailData): RenderedEmail {
  const t = translator(data.locale);
  const brandName = brand.name[data.locale];
  const subject = t("newDevice.subject", { brand: brandName });
  const title = t("newDevice.title");
  const intro = t("newDevice.intro", { brand: brandName });
  const device =
    data.browser && data.system
      ? t("newDevice.browserOn", { browser: data.browser, system: data.system })
      : (data.browser ?? data.system ?? t("newDevice.unknownDevice"));
  const detail = t("newDevice.detail", { when: when(data.at, data.locale), device });
  const yours = t("newDevice.yours");
  const notYours = t("newDevice.notYours");
  return render(data.locale, subject, t("footer", { brand: brandName }), {
    title,
    html: [
      paragraph(intro),
      paragraph(detail),
      paragraph(yours, true),
      paragraph(notYours),
      button(t("newDevice.button"), data.resetUrl),
    ],
    text: [intro, detail, "", yours, notYours, data.resetUrl],
  });
}

export type StaffLockedEmailData = { locale: Locale; minutes: number; resetUrl: string };

/** AC-3: sign in was locked after repeated wrong passwords. */
export function staffLockedEmail(data: StaffLockedEmailData): RenderedEmail {
  const t = translator(data.locale);
  const brandName = brand.name[data.locale];
  const subject = t("locked.subject", { brand: brandName });
  const title = t("locked.title");
  const intro = t("locked.intro", { minutes: data.minutes });
  const notYours = t("locked.notYours");
  return render(data.locale, subject, t("footer", { brand: brandName }), {
    title,
    html: [paragraph(intro), paragraph(notYours), button(t("locked.button"), data.resetUrl)],
    text: [intro, notYours, data.resetUrl],
  });
}

export type StaffSecurityChange =
  | "password_reset"
  | "password_changed"
  | "two_step_on"
  | "two_step_off"
  | "recovery_code_used"
  | "recovery_codes_replaced"
  // spec 0028: where the agency's settlements go was saved or replaced (never the number)
  | "payout_details";

export type StaffSecurityChangedEmailData = {
  locale: Locale;
  change: StaffSecurityChange;
  at: Date;
  resetUrl: string;
};

/** Spec 0023 review: tells the login when its password or two step sign in changed. */
export function staffSecurityChangedEmail(data: StaffSecurityChangedEmailData): RenderedEmail {
  const t = translator(data.locale);
  const brandName = brand.name[data.locale];
  const subject = t("changed.subject", { brand: brandName });
  const title = t("changed.title");
  const what = t(`changed.${data.change}`, { brand: brandName });
  const detail = t("changed.detail", { when: when(data.at, data.locale) });
  const yours = t("changed.yours");
  const notYours = t("changed.notYours", { brand: brandName });
  return render(data.locale, subject, t("footer", { brand: brandName }), {
    title,
    html: [
      paragraph(what),
      paragraph(detail),
      paragraph(yours, true),
      paragraph(notYours),
      button(t("changed.button"), data.resetUrl),
    ],
    text: [what, detail, "", yours, notYours, data.resetUrl],
  });
}
