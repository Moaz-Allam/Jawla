import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0005 AC-20, spec 0016 AC-7: the currency window's action sets the cookie first, then keeps
// the choice on a signed in tourist's account, and goes back to the page without the price filter.

const calls = vi.hoisted(() => [] as string[]);
const mocks = vi.hoisted(() => ({
  redirect: vi.fn<(path: string) => never>(() => {
    throw new Error("NEXT_REDIRECT");
  }),
  setCurrencyCookie: vi.fn<(currency: string) => Promise<void>>(),
  saveCurrencyOnAccount: vi.fn<(currency: string) => Promise<void>>(),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("./cookie", () => ({ setCurrencyCookie: mocks.setCurrencyCookie }));
vi.mock("@/lib/tourists/account", () => ({ saveCurrencyOnAccount: mocks.saveCurrencyOnAccount }));

const { setDisplayCurrency } = await import("./actions");

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  calls.length = 0;
  mocks.redirect.mockClear();
  mocks.setCurrencyCookie.mockReset().mockImplementation(async (currency) => {
    calls.push(`cookie:${currency}`);
  });
  mocks.saveCurrencyOnAccount.mockReset().mockImplementation(async (currency) => {
    calls.push(`account:${currency}`);
  });
});

describe("setDisplayCurrency", () => {
  it("sets the cookie, then the account, then returns without the price filter", async () => {
    await expect(
      setDisplayCurrency(
        form({
          currency: "JPY",
          locale: "ar",
          returnTo: "/ar/trips?min=10&cur=USD&sort=price_asc",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual(["cookie:JPY", "account:JPY"]);
    expect(mocks.redirect).toHaveBeenCalledWith("/ar/trips?sort=price_asc");
  });

  it("reads an unknown code as EGP and goes home in the locale without a safe return path", async () => {
    await expect(
      setDisplayCurrency(form({ currency: "XYZ", locale: "ar", returnTo: "//evil.example" })),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(calls).toEqual(["cookie:EGP", "account:EGP"]);
    expect(mocks.redirect).toHaveBeenCalledWith("/ar/");
  });
});
