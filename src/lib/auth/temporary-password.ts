import { randomInt } from "node:crypto";

// Spec 0002 (Value sourcing): temporary passwords for admin created logins. 16 characters from an
// alphabet without look alike characters (0 O 1 l I), so they survive being read out or retyped from
// WhatsApp, with at least one lowercase letter, uppercase letter, and digit. Returned once to the
// admin; never stored, logged, or sent to analytics.
// Plain TypeScript with no imports beyond node: so the Node scripts (admin:create, seed) can load it.

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const ALPHABET = LOWER + UPPER + DIGITS;

export const TEMPORARY_PASSWORD_LENGTH = 16;

export function generateTemporaryPassword(): string {
  for (;;) {
    let password = "";
    for (let i = 0; i < TEMPORARY_PASSWORD_LENGTH; i++) {
      password += ALPHABET.charAt(randomInt(ALPHABET.length));
    }
    if (/[a-z]/.test(password) && /[A-Z]/.test(password) && /[2-9]/.test(password)) {
      return password;
    }
  }
}
