import type { CheckoutAccount } from "@/lib/tourists/details";
import { isCountryCode } from "./countries";
import type { CheckoutDetails } from "./schemas";

// Spec 0019 AC-10: what a signed in tourist's checkout stores, whatever the form sent. The email is
// always the account's proved email (My bookings matches by it); the lead traveller's name and the
// nationality are the saved ones once there are any. The phone and the other travellers' names are
// the tourist's to change on each booking. Pure, so the rule is tested on its own.

export function applyCheckoutAccount(
  details: CheckoutDetails,
  account: CheckoutAccount,
): CheckoutDetails {
  const [lead, ...others] = details.travelers;
  const saved = account.details?.nationality;
  return {
    ...details,
    email: account.email,
    nationality: saved && isCountryCode(saved) ? saved : details.nationality,
    travelers: lead
      ? [{ ...lead, fullName: account.details?.fullName ?? lead.fullName }, ...others]
      : details.travelers,
  };
}
