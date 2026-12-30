// Promo code text (spec 0032). The same rules as the database: `private.promo_normal_code` and the
// `promo_codes_code_format` check. 4 to 20 characters, A to Z, 0 to 9 and hyphens inside, matched in
// any case and stored in capitals.

export const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,18}[A-Z0-9]$/;

/** Trimmed and in capitals; an empty code is null. */
export function normalizeCode(value: string | null | undefined): string | null {
  const code = (value ?? "").trim().toUpperCase();
  return code === "" ? null : code;
}

export function isCodeFormat(value: string): boolean {
  return CODE_PATTERN.test(value);
}

// No 0, O, 1, I, or L: a code read aloud or copied by hand survives.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** A random 8 character code for the admin form's Generate button. */
export function generateCode(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  // 256 is not a multiple of 31: drop the top values so every character is equally likely.
  let out = "";
  for (const byte of bytes) {
    if (byte >= 248) return generateCode(length);
    out += ALPHABET[byte % ALPHABET.length];
  }
  return out;
}
