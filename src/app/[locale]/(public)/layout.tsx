import type { ReactNode } from "react";
import { DisplayCurrencyProvider } from "@/components/fx/display-currency";
import { PublicSurface } from "@/components/public/public-surface";
import { currencyCookieName, loadFreshRates } from "@/lib/fx/display";

// Every customer page (home, discovery, trip, compare, checkout, booking, legal): the public surface
// of spec 0013. Route groups change no address.
//
// Owner 2026-12-17 (Vercel CPU): customer pages are cached and rebuilt at most hourly, or at once
// when staff change what they show (`revalidatePublicPages`). Pages that read a visitor's cookies or
// search text stay rendered per request. The fresh exchange rates are the same for everyone, so they
// ride along with the page and the browser draws each visitor's estimate (`display-currency.tsx`).
export const revalidate = 3600;

export default async function PublicLayout({ children }: { children: ReactNode }) {
  const fresh = await loadFreshRates();
  const rates = Object.fromEntries(
    Object.entries(fresh).map(([code, rate]) => [
      code,
      { rateE10: rate.rateE10.toString(), updatedAt: rate.updatedAt },
    ]),
  );
  return (
    <DisplayCurrencyProvider cookieName={currencyCookieName()} rates={rates}>
      <PublicSurface>{children}</PublicSurface>
    </DisplayCurrencyProvider>
  );
}
