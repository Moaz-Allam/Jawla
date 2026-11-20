import { getTranslations } from "next-intl/server";
import { ShieldIcon } from "@/components/ui/icons";
import type { AppLocale } from "@/i18n/routing";
import { brand } from "@/config/brand";
import { VerifiedInfo } from "./verified-info";

// The "Verified Provider" mark (spec 0006 slice 08b, AC-18). It shows only while
// `agencies.verified_at` is set, which only the verification status trigger writes (Approved). No
// other verification fact is ever shown: not the status, the approval time, values, or documents.
//
// `plain` is for surfaces that are one link as a whole (agency cards, trip cards, the home partner
// row): text and a decorative icon, nothing interactive. `withInfo` adds the "i" control that opens
// the explanation on hover, keyboard focus, and tap (the agency page header and the trip page agency
// block). The wording is the owner's to approve (launch gate for 08b).

export async function VerifiedBadge({
  locale,
  withInfo = false,
  size = "small",
}: {
  locale: AppLocale;
  withInfo?: boolean;
  size?: "small" | "body";
}) {
  const t = await getTranslations({ locale, namespace: "discovery.verified" });
  const mark = (
    <span
      className={`inline-flex items-center gap-1 font-semibold text-success ${size === "body" ? "text-body" : "text-small"}`}
    >
      <ShieldIcon className={size === "body" ? "size-5" : "size-4"} />
      {t("mark")}
    </span>
  );
  if (!withInfo) return mark;
  return (
    <VerifiedInfo
      mark={mark}
      label={t("infoLabel")}
      explanation={t("explanation", { brand: brand.name[locale] })}
    />
  );
}
