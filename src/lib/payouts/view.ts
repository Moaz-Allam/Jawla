import { type PayoutMethod, PAYOUT_METHODS } from "./schemas";

// Pure helpers for showing payout details (spec 0028).

export type PayoutDetails = {
  agencyId: string;
  method: PayoutMethod;
  /** The wallet's or bank's name; null for InstaPay and Vodafone Cash. */
  provider: string | null;
  accountName: string;
  account: string;
  savedAt: string;
  /** The first details this agency ever saved; anything later replaced earlier ones. */
  isFirst: boolean;
};

export function isPayoutMethod(value: string): value is PayoutMethod {
  return (PAYOUT_METHODS as readonly string[]).includes(value);
}

/**
 * An account in groups that are easy to read (010 0000 0000, or an IBAN by fours). The page draws the
 * gaps with spacing, not characters, so a copied number has no spaces in it.
 */
export function accountGroups(method: PayoutMethod, account: string): string[] {
  if (method === "bank") return account.match(/.{1,4}/g) ?? [account];
  const mobile = /^(\d{3})(\d{4})(\d{4})$/.exec(account);
  return mobile ? mobile.slice(1) : [account];
}

/**
 * Whether these details replaced earlier ones within the last `days`: a new number just before a
 * payout is how payout fraud looks, so the admin is told to check with the agency first.
 */
export function changedRecently(
  details: Pick<PayoutDetails, "isFirst" | "savedAt">,
  now: Date,
  days: number,
): boolean {
  if (details.isFirst) return false;
  return now.getTime() - Date.parse(details.savedAt) < days * 24 * 60 * 60 * 1000;
}
