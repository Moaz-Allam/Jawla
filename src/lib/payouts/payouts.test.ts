import { describe, expect, it } from "vitest";
import { isEgyptIban, normalizePayoutAccount, payoutDetailsSchema } from "./schemas";
import { accountGroups, changedRecently } from "./view";

// Spec 0028. Sample numbers belong to nobody (all zeros); the IBAN is the ISO registry's example.
const IBAN = "EG380019000500000000263180002";
const MOBILE = "01000000000";

describe("normalizePayoutAccount", () => {
  it.each([
    ["vodafone_cash", MOBILE],
    ["vodafone_cash", "0100 000 0000"],
    ["vodafone_cash", "+20 100 000 0000"],
    ["vodafone_cash", "0020-100-000-0000"],
    ["wallet", "٠١٠٠٠٠٠٠٠٠٠"],
    ["instapay", "\u200e01000000000"],
  ] as const)("reads a %s number typed as %s", (method, typed) => {
    expect(normalizePayoutAccount(method, typed)).toBe(MOBILE);
  });

  it("reads an InstaPay address in any case", () => {
    expect(normalizePayoutAccount("instapay", " Sample.Agency@InstaPay ")).toBe(
      "sample.agency@instapay",
    );
  });

  it("reads an IBAN with spaces and small letters", () => {
    expect(normalizePayoutAccount("bank", "eg38 0019 0005 0000 0000 2631 8000 2")).toBe(IBAN);
  });

  it.each([
    ["vodafone_cash", "0100000000"],
    ["vodafone_cash", "01300000000"],
    ["vodafone_cash", "0223456789"],
    ["vodafone_cash", "sample@instapay"],
    ["wallet", ""],
    ["instapay", "sample@bank"],
    ["instapay", "@instapay"],
    ["bank", "EG380019000500000000263180003"],
    ["bank", MOBILE],
  ] as const)("refuses %s %s", (method, typed) => {
    expect(normalizePayoutAccount(method, typed)).toBeNull();
  });
});

describe("isEgyptIban", () => {
  it("catches one wrong digit and swapped digits", () => {
    expect(isEgyptIban(IBAN)).toBe(true);
    expect(isEgyptIban(IBAN.replace("2631", "2632"))).toBe(false);
    expect(isEgyptIban(IBAN.replace("2631", "6231"))).toBe(false);
  });
});

describe("payoutDetailsSchema", () => {
  const input = {
    method: "vodafone_cash",
    provider: "left over",
    accountName: "  Sample Agency ",
    account: MOBILE,
    accountAgain: "0100 000 0000",
  };
  const code = (change: object) => {
    const result = payoutDetailsSchema.safeParse({ ...input, ...change });
    return result.success ? null : result.error.issues[0]?.message;
  };

  it("keeps the wallet name only where one is needed", () => {
    expect(payoutDetailsSchema.parse(input)).toEqual({
      method: "vodafone_cash",
      provider: null,
      accountName: "Sample Agency",
      account: MOBILE,
    });
    expect(
      payoutDetailsSchema.parse({ ...input, method: "wallet", provider: " Sample Wallet " })
        .provider,
    ).toBe("Sample Wallet");
  });

  it("names the field that is wrong", () => {
    expect(code({ method: "cash" })).toBe("invalid_payout_method");
    expect(code({ accountName: "A" })).toBe("invalid_payout_name");
    expect(code({ accountName: "A\nB" })).toBe("invalid_payout_name");
    expect(code({ method: "bank", provider: " " })).toBe("invalid_payout_provider");
    expect(code({ account: "123" })).toBe("invalid_payout_account");
    expect(code({ accountAgain: "01000000001" })).toBe("payout_account_mismatch");
  });
});

describe("accountGroups", () => {
  it("splits numbers for reading without losing a character", () => {
    expect(accountGroups("vodafone_cash", MOBILE)).toEqual(["010", "0000", "0000"]);
    expect(accountGroups("instapay", "sample@instapay")).toEqual(["sample@instapay"]);
    expect(accountGroups("bank", IBAN).join("")).toBe(IBAN);
  });
});

describe("changedRecently", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  it("warns about a replaced number for the set days, never about the first one", () => {
    const savedAt = "2026-12-20T12:00:00Z";
    expect(changedRecently({ isFirst: false, savedAt }, now, 14)).toBe(true);
    expect(changedRecently({ isFirst: true, savedAt }, now, 14)).toBe(false);
    expect(changedRecently({ isFirst: false, savedAt: "2026-12-01T12:00:00Z" }, now, 14)).toBe(
      false,
    );
  });
});
