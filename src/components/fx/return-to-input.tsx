"use client";

import { usePathname, useSearchParams } from "next/navigation";

/** The current page address for the picker's `returnTo` (the server action validates it). */
export function ReturnToInput() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return <input type="hidden" name="returnTo" value={`${pathname}${search ? `?${search}` : ""}`} />;
}
