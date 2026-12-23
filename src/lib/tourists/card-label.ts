// How a saved card is named on screen (spec 0029). Pure; unit tested in card-label.test.ts.

const BRANDS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  meeza: "Meeza",
  amex: "American Express",
  "american express": "American Express",
};

/** Brand names stay in Latin letters in both languages, as on the card itself. */
export function cardBrand(brand: string): string {
  return BRANDS[brand] ?? brand.charAt(0).toUpperCase() + brand.slice(1);
}

/** As printed on the card: `09/30`. */
export function cardExpiry(card: { expMonth: number; expYear: number }): string {
  return `${String(card.expMonth).padStart(2, "0")}/${String(card.expYear % 100).padStart(2, "0")}`;
}
