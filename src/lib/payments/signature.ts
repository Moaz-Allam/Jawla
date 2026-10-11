import { createHmac, timingSafeEqual } from "node:crypto";

// XPay's webhook signature (docs.xpay.app, verifying signatures): header `t=<unix seconds>,v1=<hex>`,
// HMAC-SHA256 over "<t>.<raw body>" with the endpoint secret, at most 300 seconds old. The fake
// provider signs the same way with its public secret, so the route code is exercised identically.

export const SIGNATURE_TOLERANCE_SECONDS = 300;

function digest(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function signatureHeader(secret: string, rawBody: string, timestampSeconds: number): string {
  const t = String(Math.floor(timestampSeconds));
  return `t=${t},v1=${digest(secret, t, rawBody)}`;
}

/** True only for a well formed header whose timestamp is fresh and one `v1` matches. */
export function verifySignature(
  secret: string,
  header: string | null | undefined,
  rawBody: string,
  nowSeconds: number,
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): boolean {
  if (!secret || !header) return false;

  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1") signatures.push(value);
  }
  if (timestamp === null || !/^\d{1,12}$/.test(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > toleranceSeconds) return false;

  const expected = Buffer.from(digest(secret, timestamp, rawBody), "utf8");
  return signatures.some((signature) => {
    const given = Buffer.from(signature, "utf8");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
