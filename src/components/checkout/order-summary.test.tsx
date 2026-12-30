import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { createTranslator } from "next-intl";
import { expect, it, vi } from "vitest";
import type { CheckoutBooking } from "@/lib/bookings/queries";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";

// Spec 0033 AC-16 with spec 0032: one price for the whole group is shown as one price, before and after a
// promo code, and no price per person is made up for it (rule 2).

vi.mock("next-intl/server", () => ({
  getTranslations: async ({ locale, namespace }: { locale: "en" | "ar"; namespace: string }) =>
    createTranslator({
      locale,
      messages: (locale === "ar" ? ar : en) as never,
      namespace: namespace as never,
    }),
}));
vi.mock("./promo-code-field", () => ({ PromoCodeField: () => <i>promo field</i> }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));

const { OrderSummaryCard } = await import("./order-summary");

const booking = {
  ...{ id: "b1", reference: "BK-7KQ2MX", adults: 2, children: 1, promo: null },
  ...{ adultPricePiasters: null, childPricePiasters: null, groupPricePiasters: 1_800_000 },
  ...{ totalPiasters: 1_800_000, departsAt: "2027-02-01T05:00:00Z", mandatoryFees: [] },
  trip: { title: "Our Sinai", slug: null, childMaxAge: 11, custom: true, join: null, addOns: [] },
  ...{
    addOns: [],
    addOnsPiasters: 0,
    addOnsEgyptians: 0,
    addOnsOthers: 0,
    joinsBy: null,
    hotelName: null,
  },
  agencyName: "Nile Tours",
  freeCancellationHours: 24,
} as unknown as CheckoutBooking;

async function draw(locale: "en" | "ar", change: Partial<CheckoutBooking> = {}) {
  const errors: unknown[] = [];
  const stream = await renderToReadableStream(
    <OrderSummaryCard booking={{ ...booking, ...change }} locale={locale} />,
    { onError: (error) => void errors.push(error) },
  );
  await stream.allReady;
  expect(errors).toEqual([]);
  return new Response(stream).text();
}

it.each(["en", "ar"] as const)("shows one price for the group in %s", async (locale) => {
  const html = await draw(locale);
  expect(html).toContain("18,000");
  expect(html).not.toMatch(/checkout\.|undefined|NaN|>null/);
});

it("takes a promo code off the group price", async () => {
  const html = await draw("en", {
    totalPiasters: 1_530_000,
    promo: { code: "LAUNCH15", percent: 15, discountPiasters: 270_000 } as never,
  });
  expect(html).toContain("18,000");
  expect(html).toContain("2,700");
  expect(html).toContain("15,300");
});
