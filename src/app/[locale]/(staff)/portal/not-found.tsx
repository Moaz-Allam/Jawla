import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// Spec 0007 AC-1, AC-5: the portal's own 404, inside the portal frame. An unknown trip, a draft, a
// malformed id, and another agency's trip all look the same.
export default function PortalNotFound() {
  const t = useTranslations("portal.notFound");
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
      <p className="max-w-prose text-body text-ink-muted">{t("body")}</p>
      <div>
        <Link href="/portal" className={buttonClasses("primary")}>
          {t("back")}
        </Link>
      </div>
    </section>
  );
}
