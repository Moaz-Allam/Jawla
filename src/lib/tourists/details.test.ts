import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyCheckoutAccount } from "@/lib/bookings/account-details";

// Spec 0019 AC-9 to AC-11: saved checkout details. Read and written only with the tourist's own
// session and only for a tourist the database counts; the checkout applies the account email always
// and the saved name and nationality once saved; Settings keeps the checkout's rules and messages.

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

let session: { status: string; email: string | null } = { status: "guest", email: null };
vi.mock("./queries", () => ({ getTouristSession: async () => session }));

type Answer = { data: unknown; error: { code: string; message: string } | null };
let answers: Record<string, Answer> = {};
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const rpc = vi.fn(async (name: string, _args?: Record<string, unknown>) => {
  return answers[name] ?? { data: null, error: null };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ schema: () => ({ rpc }) }),
}));

const { loadCheckoutAccount, loadMyDetails, saveMyDetails } = await import("./details");
const { saveDetails } = await import("./details-actions");

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  session = { status: "guest", email: null };
  answers = {};
});

// Spec 0020: the booking link signs in with the server's own client, whose session the request
// cookies do not carry yet, so both reads and writes take that client when given.
describe("the signed in client", () => {
  it("is the one loadMyDetails and saveMyDetails use when given", async () => {
    const ownRpc = vi.fn(async (name: string) =>
      name === "my_details"
        ? {
            data: [{ full_name: "Mona Adel", phone: "+201001234567", nationality: "EG" }],
            error: null,
          }
        : { data: null, error: null },
    );
    const own = { schema: () => ({ rpc: ownRpc }) } as unknown as Parameters<
      typeof loadMyDetails
    >[0];
    await expect(loadMyDetails(own)).resolves.toEqual({
      fullName: "Mona Adel",
      phone: "+201001234567",
      nationality: "EG",
    });
    await expect(
      saveMyDetails({ fullName: "Mona Adel", phone: "+201001234567", nationality: "EG" }, own),
    ).resolves.toEqual({ ok: true });
    expect(ownRpc.mock.calls.map(([name]) => name)).toEqual(["my_details", "save_my_details"]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("loadCheckoutAccount", () => {
  it("is null for a guest or staff, and reads nothing", async () => {
    expect(await loadCheckoutAccount()).toBeNull();
    session = { status: "other", email: "staff@example.com" };
    expect(await loadCheckoutAccount()).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("gives the proved email and the saved details", async () => {
    session = { status: "tourist", email: "mona@example.com" };
    answers.my_details = {
      data: [{ full_name: "Mona Adel", phone: "+201001234567", nationality: "EG" }],
      error: null,
    };
    expect(await loadCheckoutAccount()).toEqual({
      email: "mona@example.com",
      details: { fullName: "Mona Adel", phone: "+201001234567", nationality: "EG" },
    });
  });

  it("has no details before the first save", async () => {
    session = { status: "tourist", email: "mona@example.com" };
    answers.my_details = { data: [], error: null };
    expect(await loadCheckoutAccount()).toEqual({ email: "mona@example.com", details: null });
  });

  it("throws on a read failure (the checkout catches it and goes on as a guest's)", async () => {
    answers.my_details = { data: null, error: { code: "XX000", message: "down" } };
    await expect(loadMyDetails()).rejects.toThrow("XX000");
  });
});

describe("applyCheckoutAccount (AC-10)", () => {
  const details = {
    reference: "BK-7KQ2MX",
    email: "typed@example.com",
    phone: "+201001234567",
    nationality: "FR" as const,
    travelers: [
      { fullName: "Typed Name", type: "adult" as const },
      { fullName: "Yusuf", type: "child" as const },
    ],
  };

  it("always uses the account email; keeps what was typed before anything is saved", () => {
    expect(applyCheckoutAccount(details, { email: "mona@example.com", details: null })).toEqual({
      ...details,
      email: "mona@example.com",
    });
  });

  it("uses the saved lead name and nationality, keeps the typed phone and other travelers", () => {
    const applied = applyCheckoutAccount(details, {
      email: "mona@example.com",
      details: { fullName: "Mona Adel", phone: "+201000000000", nationality: "EG" },
    });
    expect(applied).toEqual({
      ...details,
      email: "mona@example.com",
      nationality: "EG",
      travelers: [
        { fullName: "Mona Adel", type: "adult" },
        { fullName: "Yusuf", type: "child" },
      ],
    });
  });

  it("ignores a saved nationality that is not a country on the list", () => {
    const applied = applyCheckoutAccount(details, {
      email: "mona@example.com",
      details: { fullName: "Mona Adel", phone: "+201000000000", nationality: "ZZ" },
    });
    expect(applied.nationality).toBe("FR");
  });
});

describe("saveDetails (AC-11)", () => {
  const valid = { fullName: " Mona Adel ", phone: "+20 100 123 4567", nationality: "eg" };

  it("refuses anyone but a tourist, and writes nothing", async () => {
    expect(await saveDetails(null, form(valid))).toEqual({ ok: false, code: "not_allowed" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns every wrong field with the checkout's codes", async () => {
    session = { status: "tourist", email: "mona@example.com" };
    const result = await saveDetails(null, form({ fullName: "", phone: "0100", nationality: "" }));
    expect(result).toMatchObject({
      ok: false,
      fields: {
        fullName: "invalid_name",
        phone: "invalid_phone",
        nationality: "invalid_nationality",
      },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("saves the normalized details with the tourist's own session", async () => {
    session = { status: "tourist", email: "mona@example.com" };
    expect(await saveDetails(null, form(valid))).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("save_my_details", {
      p_full_name: "Mona Adel",
      p_phone: "+201001234567",
      p_nationality: "EG",
    });
  });

  it("passes on the database's refusal, and reports a failure as unavailable", async () => {
    session = { status: "tourist", email: "mona@example.com" };
    answers.save_my_details = { data: null, error: { code: "P0001", message: "invalid_phone" } };
    expect(await saveDetails(null, form(valid))).toEqual({ ok: false, code: "invalid_phone" });
    answers.save_my_details = { data: null, error: { code: "XX000", message: "down" } };
    expect(await saveDetails(null, form(valid))).toEqual({ ok: false, code: "unavailable" });
  });
});
