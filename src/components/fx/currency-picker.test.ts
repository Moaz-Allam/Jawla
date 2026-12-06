import { describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0016 AC-10, AC-11: the currency window's order: EGP and the Popular five first, then the rest
// by name in the page's language, with names from Intl (no strings).

vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/lib/fx/display", () => ({ displayContext: async () => ({}) }));
vi.mock("@/lib/fx/actions", () => ({ setDisplayCurrency: async () => undefined }));

const { currencyOptions } = await import("./currency-picker");

describe("currencyOptions", () => {
  it("puts EGP, USD, EUR, GBP, SAR, AED first", () => {
    expect(currencyOptions("en").popular.map((option) => option.code)).toEqual([
      "EGP",
      "USD",
      "EUR",
      "GBP",
      "SAR",
      "AED",
    ]);
  });

  it("lists every other configured currency once, by its English name", () => {
    const { popular, rest } = currencyOptions("en");
    expect(popular.length + rest.length).toBe(platform.displayCurrencies.length + 1);
    expect(new Set([...popular, ...rest].map((option) => option.code)).size).toBe(32);
    const names = rest.map((option) => option.name);
    expect(names).toEqual([...names].sort(new Intl.Collator("en").compare));
    expect(rest.find((option) => option.code === "JPY")?.name).toBe("Japanese Yen");
  });

  it("names and sorts in Arabic on Arabic pages", () => {
    const { popular, rest } = currencyOptions("ar");
    expect(popular[0]).toEqual({ code: "EGP", name: "جنيه مصري" });
    const names = rest.map((option) => option.name);
    expect(names).toEqual([...names].sort(new Intl.Collator("ar").compare));
    expect(names.every((name) => /[؀-ۿ]/.test(name))).toBe(true);
  });
});
