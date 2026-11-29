import { createHmac } from "node:crypto";

// RFC 6238 time based codes (SHA-1, 30 second steps, 6 digits), the defaults Supabase Auth TOTP and
// authenticator apps use (spec 0011 AC-10). Node `crypto` only: no new dependency. Test code only.

const STEP_SECONDS = 30;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Decodes an RFC 4648 base32 key (as shown at setup or seeded locally); spaces and `=` ignored. */
export function base32Decode(key: string): Buffer {
  const clean = key.replace(/[\s=]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("Not a base32 key");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** The step number for a time (milliseconds since the epoch). */
export function stepAt(timeMs: number): number {
  return Math.floor(timeMs / 1000 / STEP_SECONDS);
}

/** The 6 digit code for a key at a given step (RFC 4226 dynamic truncation). */
export function totpAtStep(key: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(key)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 1_000_000).padStart(6, "0");
}

/** The current code; compute it right before submitting. */
export function totp(key: string, timeMs = Date.now()): string {
  return totpAtStep(key, stepAt(timeMs));
}

/** Milliseconds until the next step starts. */
export function msUntilNextStep(timeMs = Date.now()): number {
  return STEP_SECONDS * 1000 - (timeMs % (STEP_SECONDS * 1000));
}
