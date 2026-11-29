// Spec 0004 AC-31: "Contact support" opens WhatsApp to our support number with the booking reference
// prefilled; without a number the pages say support is coming soon. Never an agency contact (brief §22).

/** The wa.me link, or null when no valid number is configured (digits with the country code). */
export function whatsAppSupportUrl(number: string | undefined, message: string): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/**
 * Spec 0010 AC-1: the trip page's own public address for the support message, `/ar` prefixed for
 * Arabic (English is unprefixed). `origin` is `appOrigin()`.
 */
export function tripPageAddress(origin: string, slug: string, locale: "en" | "ar"): string {
  return `${origin}${locale === "ar" ? "/ar" : ""}/trips/${slug}`;
}
