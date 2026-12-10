"use client";

import { type ComponentProps, useId, useState } from "react";
import { MenuIcon, SearchIcon } from "@/components/ui/icons";
import { Link } from "@/i18n/navigation";

const ITEM =
  "flex min-h-11 w-full items-center gap-3 rounded-control px-3 text-start text-body text-ink transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

type Href = ComponentProps<typeof Link>["href"];

/**
 * Owner 2026-12-10: the Menu is back on phones and tablets (below 1280px, where the header lists no
 * pages; it had been removed on 2026-12-05). A three line button in the search icon's place opens the
 * native `popover` (Escape and a click outside close it, and it works before hydration) with search
 * trips first, then the same site pages the wide header lists.
 */
export function SiteMenu({
  label,
  navLabel,
  searchLabel,
  links,
  buttonClassName,
}: {
  label: string;
  navLabel: string;
  searchLabel: string;
  links: readonly { href: Href; label: string }[];
  buttonClassName: string;
}) {
  const menuId = `site-menu-${useId().replace(/:/g, "")}`;
  const [open, setOpen] = useState(false);
  const hide = () => document.getElementById(menuId)?.hidePopover();

  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-expanded={open}
        aria-label={label}
        className={buttonClassName}
      >
        <MenuIcon className="size-5" />
      </button>
      <div
        id={menuId}
        popover="auto"
        onToggle={(event) => setOpen(event.newState === "open")}
        className="fixed inset-auto end-4 top-17 m-0 w-72 max-w-[calc(100vw-2rem)] rounded-card border border-ink/10 bg-surface p-2 text-ink shadow-card"
      >
        <nav aria-label={navLabel}>
          <ul className="flex flex-col">
            <li>
              <Link href="/trips" onClick={hide} className={ITEM}>
                <SearchIcon className="size-5 shrink-0 text-ink-muted" />
                {searchLabel}
              </Link>
            </li>
            {links.map((link) => (
              <li key={link.label}>
                <Link href={link.href} onClick={hide} className={ITEM}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </>
  );
}
