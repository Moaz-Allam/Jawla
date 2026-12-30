"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";

// Spec 0007 AC-2: the portal's section links, the current one marked with aria-current. On phones the
// bar scrolls sideways inside itself, never the page. Custom trips shows only to agencies that have it (spec
// 0032 AC-25).

const ITEMS = [
  { href: "/portal", key: "dashboard", exact: true },
  { href: "/portal/trips", key: "trips", exact: false },
  { href: "/portal/custom-trips", key: "customTrips", exact: false },
  { href: "/portal/bookings", key: "bookings", exact: false },
  { href: "/portal/payout", key: "payout", exact: false },
  { href: "/portal/reviews", key: "reviews", exact: false },
  { href: "/portal/profile", key: "profile", exact: false },
] as const;

export function PortalNav({ customTrips }: { customTrips: boolean }) {
  const t = useTranslations("portal.nav");
  const pathname = usePathname();
  const items = ITEMS.filter((item) => item.key !== "customTrips" || customTrips);

  return (
    <nav aria-label={t("label")} className="border-t border-ink-muted/10">
      <ul className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4">
        {items.map((item) => {
          const current = item.exact
            ? pathname === item.href
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.key} className="shrink-0">
              <Link
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex min-h-11 items-center border-b-2 px-3 text-body font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                  current
                    ? "border-primary text-primary"
                    : "border-transparent text-ink-muted hover:text-primary"
                }`}
              >
                {t(item.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
