"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";

// The admin menu (admin dashboard plan, "Shell and menu"): grouped by kind of work, with a count on
// the items that wait on an admin. A sidebar from `lg` up; on phones a Menu button opens the
// same list. The <nav> itself always stays rendered, so its name is there at every width.

type Key =
  | "overview"
  | "analytics"
  | "bookings"
  | "payments"
  | "settlements"
  | "trips"
  | "photos"
  | "tripLists"
  | "promoCodes"
  | "customTrips"
  | "agencies"
  | "destinations"
  | "reviews"
  | "homePage"
  | "staff"
  | "audit";

const GROUPS: { key: string; links: { href: string; key: Key }[] }[] = [
  {
    key: "main",
    links: [
      { href: "/admin", key: "overview" },
      { href: "/admin/analytics", key: "analytics" },
    ],
  },
  {
    key: "operations",
    links: [
      { href: "/admin/bookings", key: "bookings" },
      { href: "/admin/custom-trips", key: "customTrips" },
      { href: "/admin/payments", key: "payments" },
      { href: "/admin/settlements", key: "settlements" },
      { href: "/admin/promo-codes", key: "promoCodes" },
    ],
  },
  {
    key: "catalogue",
    links: [
      { href: "/admin/trips", key: "trips" },
      { href: "/admin/photos", key: "photos" },
      { href: "/admin/trip-lists", key: "tripLists" },
      { href: "/admin/agencies", key: "agencies" },
      { href: "/admin/destinations", key: "destinations" },
      { href: "/admin/reviews", key: "reviews" },
    ],
  },
  { key: "site", links: [{ href: "/admin/home", key: "homePage" }] },
  {
    key: "team",
    links: [
      { href: "/admin/staff", key: "staff" },
      { href: "/admin/audit", key: "audit" },
    ],
  },
];

export function AdminNav({ counts }: { counts: Partial<Record<Key, number>> }) {
  const t = useTranslations("admin.nav");
  const pathname = usePathname();
  // Open for the page it was opened on: following a link on a phone closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  const isCurrent = (href: string) =>
    href === "/admin"
      ? pathname === "/admin"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav aria-label={t("label")} className="lg:sticky lg:top-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="admin-menu"
        onClick={() => setOpenOn(open ? null : pathname)}
        className="inline-flex min-h-11 items-center gap-2 rounded-control border border-ink-muted/30 bg-surface px-3 text-small font-semibold text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:hidden"
      >
        {t(open ? "closeMenu" : "openMenu")}
      </button>
      <div id="admin-menu" className={`${open ? "mt-3 block" : "hidden"} lg:mt-0 lg:block`}>
        {GROUPS.map((group) => (
          <div key={group.key} className="mb-4 last:mb-0">
            {group.key !== "main" && (
              <p className="mb-1 px-3 text-small font-semibold text-ink-muted">
                {t(`groups.${group.key}` as Parameters<typeof t>[0])}
              </p>
            )}
            <ul className="flex flex-col gap-0.5">
              {group.links.map(({ href, key }) => {
                const current = isCurrent(href);
                const count = counts[key] ?? 0;
                return (
                  <li key={key}>
                    <Link
                      href={href}
                      aria-current={current ? "page" : undefined}
                      className={`flex min-h-11 items-center justify-between gap-2 rounded-control px-3 text-small font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                        current ? "bg-primary text-surface" : "text-ink hover:bg-primary/5"
                      }`}
                    >
                      <span>{t(key)}</span>
                      {count > 0 && (
                        <span
                          className={`rounded-full px-2 text-small ${
                            current ? "bg-surface text-primary" : "bg-accent/25 text-ink"
                          }`}
                        >
                          <span aria-hidden="true">{count}</span>
                          <span className="sr-only">{t("waiting", { count })}</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
