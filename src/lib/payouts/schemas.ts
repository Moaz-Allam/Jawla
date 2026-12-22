import { z } from "zod";

// Spec 0028: how Leal pays an agency. The database checks the same rules again
// (private.payout_account_valid); these give the form its message next to the right field.

export const PAYOUT_METHODS = ["instapay", "vodafone_cash", "wallet", "bank"] as const;
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];

export const PAYOUT_NAME_MAX = 120;
export const PAYOUT_PROVIDER_MAX = 80;

/** Methods whose wallet or bank has to be named. */
export function needsProvider(method: PayoutMethod): boolean {
  return method === "wallet" || method === "bank";
}

const EGYPT_MOBILE = /^01[0125][0-9]{8}$/;
const INSTAPAY_ADDRESS = /^[a-z0-9][a-z0-9._-]{1,48}@instapay$/;

/** Arabic Indic digits (٠ and ۰ rows) typed on an Arabic keyboard, as 0 to 9. */
function westernDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0));
}

/** An Egyptian IBAN with the ISO 13616 check (mod 97), so one wrong digit is caught. */
export function isEgyptIban(iban: string): boolean {
  if (!/^EG[0-9]{27}$/.test(iban)) return false;
  // "EG" counts as 1416; the country and check digits move to the end.
  return BigInt(`${iban.slice(4)}1416${iban.slice(2, 4)}`) % 97n === 1n;
}

/**
 * What the agency typed, as it is kept: no spaces, dashes, or invisible marks; a mobile number in its
 * local form (01...), an InstaPay address in lower case, an IBAN in capitals. Null when it is not a
 * valid account for the method.
 */
export function normalizePayoutAccount(method: PayoutMethod, raw: string): string | null {
  const text = westernDigits(raw).replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  if (method === "bank") {
    const iban = text.replaceAll("-", "").toUpperCase();
    return isEgyptIban(iban) ? iban : null;
  }
  if (method === "instapay" && text.includes("@")) {
    const address = text.toLowerCase();
    return INSTAPAY_ADDRESS.test(address) ? address : null;
  }
  const mobile = text.replace(/[-()]/g, "").replace(/^(?:\+|00)?20(?=1)/, "0");
  return EGYPT_MOBILE.test(mobile) ? mobile : null;
}

export type PayoutInput = {
  method: PayoutMethod;
  provider: string | null;
  accountName: string;
  account: string;
};

const CONTROL = /\p{Cc}/u;

/** The form's input as it is saved; the first failing field decides the code. */
export const payoutDetailsSchema = z
  .object({
    method: z.enum(PAYOUT_METHODS, "invalid_payout_method"),
    provider: z.string().trim(),
    accountName: z
      .string()
      .trim()
      .min(2, "invalid_payout_name")
      .max(PAYOUT_NAME_MAX, "invalid_payout_name")
      .refine((name) => !CONTROL.test(name), "invalid_payout_name"),
    account: z.string(),
    accountAgain: z.string(),
  })
  .transform((input, context): PayoutInput => {
    const refuse = (message: string) => {
      context.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    const named = needsProvider(input.method);
    if (
      named &&
      (input.provider.length === 0 ||
        input.provider.length > PAYOUT_PROVIDER_MAX ||
        CONTROL.test(input.provider))
    ) {
      return refuse("invalid_payout_provider");
    }
    const account = normalizePayoutAccount(input.method, input.account);
    if (!account) return refuse("invalid_payout_account");
    // A mobile number has no check digit: typing it twice is what catches a wrong one.
    if (normalizePayoutAccount(input.method, input.accountAgain) !== account) {
      return refuse("payout_account_mismatch");
    }
    return {
      method: input.method,
      provider: named ? input.provider : null,
      accountName: input.accountName,
      account,
    };
  });
