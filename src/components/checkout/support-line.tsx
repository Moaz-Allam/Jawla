import { getTranslations } from "next-intl/server";
import { ChatIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import { whatsAppSupportUrl } from "@/lib/bookings/support";

/**
 * Spec 0004 AC-31: "Contact support" on WhatsApp with the booking reference, when our support number
 * is set; otherwise the "coming soon" line. Never an agency contact.
 */
export async function SupportLine({ reference, locale }: { reference: string; locale: AppLocale }) {
  const t = await getTranslations({ locale, namespace: "checkout.support" });
  const url = whatsAppSupportUrl(
    process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP,
    t("message", { reference }),
  );
  if (!url) return <p className="text-small text-ink-muted">{t("soon")}</p>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 w-fit items-center gap-2 text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <ChatIcon className="size-5" />
      {t("contact")}
    </a>
  );
}
