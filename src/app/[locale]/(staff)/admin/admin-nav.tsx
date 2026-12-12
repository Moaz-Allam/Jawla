"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

const LINKS = [
  { href: "/admin/bookings", key: "bookings" },
  { href: "/admin/payments", key: "payments" },
  { href: "/admin/settlements", key: "settlements" },
  { href: "/admin/reviews", key: "reviews" },
  { href: "/admin/agencies", key: "agencies" },
  { href: "/admin/trips", key: "trips" },
  { href: "/admin/destinations", key: "destinations" },
  { href: "/admin/home", key: "homePage" },
  { href: "/admin/staff", key: "staff" },
  { href: "/admin/audit", key: "audit" },
  { href: "/account/password", key: "changePassword" },
] as const;

export function AdminNav() {
  const t = useTranslations("admin.nav");
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")}>
      <ul className="flex flex-wrap gap-1">
        {LINKS.map(({ href, key }) => {
          const current = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-control px-3 text-small font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface ${
                  current ? "bg-surface text-primary" : "text-surface hover:bg-surface/10"
                }`}
              >
                {t(key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
