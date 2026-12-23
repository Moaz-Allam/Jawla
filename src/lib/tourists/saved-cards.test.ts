import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0029 part A: saved cards never block or change a payment; a card is kept only when it was asked
// for and the provider names it; and it is shown as removed only once the provider forgot it.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/bookings/tokens", () => ({ appHmacSecret: () => "secret" }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`);
  },
}));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
const warn = vi.fn();
vi.mock("@/lib/observability/logger", () => ({ logger: { warn } }));

let enabled = true;
const removeCard = vi.fn(async (): Promise<void> => undefined);
const card = { methodId: "pm_1", brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 };
const getCheckout = vi.fn(async (): Promise<{ card: typeof card | null }> => ({ card }));
vi.mock("@/lib/payments", () => ({
  savedCardsEnabled: () => enabled,
  getPaymentProvider: () => ({ name: "fake", getCheckout, removeCard }),
}));

let payment: Record<string, unknown> | null;
let reference: unknown[] = [{ provider: "fake", provider_method_id: "pm_1" }];
const adminRpc = vi.fn(async (name: string) => ({
  data: name === "saved_card_reference" ? reference : true,
  error: null,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    schema: () => ({ rpc: adminRpc }),
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: payment }) }) }),
    }),
  }),
}));
const rows = [{ id: "c1", brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 }];
const myCards = vi.fn(async (): Promise<{ data: unknown; error: unknown }> => ({
  data: rows,
  error: null,
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ schema: () => ({ rpc: myCards }) }),
}));
let session: { status: string; email?: string | null } = { status: "tourist", email: "a@b.co" };
vi.mock("./queries", () => ({
  touristUserId: async () => (session.status === "tourist" ? "user-1" : null),
  getTouristSession: async () => session,
}));

const { cardsAtProvider, checkoutCustomer, customerRef, forgetCardsAtProvider, keepPaidCard } =
  await import("./saved-cards");
const { removeSavedCard } = await import("./saved-card-actions");

beforeEach(() => {
  vi.clearAllMocks();
  enabled = true;
  session = { status: "tourist", email: "a@b.co" };
  payment = { provider: "fake", provider_session_id: "cs_1", save_card_for: "user-1" };
  reference = [{ provider: "fake", provider_method_id: "pm_1" }];
});

describe("checkoutCustomer (AC-A2, AC-A3)", () => {
  it("names a tourist to the provider only when they save a card or have one", async () => {
    expect(await checkoutCustomer("user-1", true)).toEqual({
      ref: customerRef("user-1"),
      saveCard: true,
    });
    expect(await checkoutCustomer("user-1", false)).toMatchObject({ saveCard: false });
    myCards.mockResolvedValueOnce({ data: [], error: null });
    expect(await checkoutCustomer("user-1", false)).toBeUndefined();
    expect(await checkoutCustomer(null, true)).toBeUndefined();
    enabled = false;
    expect(await checkoutCustomer("user-1", true)).toBeUndefined();
  });

  it("is a plain checkout when the cards cannot be read", async () => {
    myCards.mockResolvedValueOnce({ data: null, error: { code: "57014" } });
    expect(await checkoutCustomer("user-1", false)).toBeUndefined();
  });

  it("gives the provider a reference that is not the user id", () => {
    expect(customerRef("user-1")).toMatch(/^[0-9a-f]{64}$/);
    expect(customerRef("user-1")).not.toBe(customerRef("user-2"));
  });
});

describe("keepPaidCard (AC-A4)", () => {
  it("keeps the card of a payment that asked for it", async () => {
    await keepPaidCard("p1");
    expect(adminRpc).toHaveBeenCalledWith("keep_paid_card", {
      p_payment_id: "p1",
      p_method_id: "pm_1",
      p_brand: "visa",
      p_last4: "4242",
      p_exp_month: 12,
      p_exp_year: 2030,
    });
  });

  it("asks nothing for any other payment, and never throws", async () => {
    payment = { ...payment, save_card_for: null };
    await keepPaidCard("p1");
    expect(getCheckout).not.toHaveBeenCalled();
    payment = { provider: "fake", provider_session_id: "cs_1", save_card_for: "user-1" };
    getCheckout.mockResolvedValueOnce({ card: null });
    await keepPaidCard("p1");
    getCheckout.mockRejectedValueOnce(new Error("XPay down"));
    await expect(keepPaidCard("p1")).resolves.toBeUndefined();
    enabled = false;
    await keepPaidCard("p1");
    expect(adminRpc).not.toHaveBeenCalled();
  });
});

describe("removing (AC-A6, AC-A7)", () => {
  const form = (cardId: string) => {
    const data = new FormData();
    data.set("locale", "en");
    data.set("cardId", cardId);
    return data;
  };
  const CARD = "6f2c1f7e-2b8a-4c39-9a51-0d4b9b3c2e11";

  it("has the provider forget it first, then forgets it here", async () => {
    expect(await removeSavedCard(null, form(CARD))).toEqual({ ok: true });
    expect(removeCard).toHaveBeenCalledWith({
      customerRef: customerRef("user-1"),
      methodId: "pm_1",
    });
    expect(adminRpc).toHaveBeenLastCalledWith("forget_saved_card", {
      p_card_id: CARD,
      p_user_id: "user-1",
    });
  });

  it("keeps showing it when the provider did not forget it", async () => {
    removeCard.mockRejectedValueOnce(new Error("XPay card removal refused (404)."));
    expect(await removeSavedCard(null, form(CARD))).toEqual({ ok: false });
    expect(adminRpc).not.toHaveBeenCalledWith("forget_saved_card", expect.anything());
    expect(raiseAlert).toHaveBeenCalled();
  });

  it("does nothing for a card that is not theirs, a bad id, or no session", async () => {
    reference = [];
    await removeSavedCard(null, form(CARD));
    expect(await removeSavedCard(null, form("1"))).toEqual({ ok: false });
    session = { status: "anonymous" };
    await expect(removeSavedCard(null, form(CARD))).rejects.toThrow("REDIRECT /sign-in");
    expect(removeCard).not.toHaveBeenCalled();
  });

  it("forgets every card of a deleted account, switched on or off, and alerts about any left", async () => {
    enabled = false;
    const cards = await cardsAtProvider();
    expect(cards).toEqual({ customerRef: customerRef("user-1"), methodIds: ["pm_1"] });
    await forgetCardsAtProvider(cards);
    expect(raiseAlert).not.toHaveBeenCalled();
    removeCard.mockRejectedValueOnce(new Error("down"));
    await forgetCardsAtProvider(cards);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Saved cards of a deleted account stayed at the provider",
      { left: 1 },
      "error",
    );
  });
});
