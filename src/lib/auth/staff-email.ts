import "server-only";
import { createHmac } from "node:crypto";
import { appHmacSecret } from "@/lib/bookings/tokens";
import { isDeployment } from "@/lib/site";

// Spec 0023: shared pieces of the staff sign in, lock, and reset. Rate limit keys never hold a plain
// email: HMAC-SHA256(APP_HMAC_SECRET, …), hex, as for tourists (spec 0012 AC-9).

/** An email as staff type it at sign in: trimmed and lowercased, or null when it is no email. */
export function normalizeStaffEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return null;
  return email;
}

export function staffEmailHash(email: string, secret: string = appHmacSecret()): string {
  return createHmac("sha256", secret).update(`staff-email:v1:${email}`).digest("hex");
}

/** AC-9: the device cookie, `__Host-` prefixed on deployments like the other cookies. */
export function deviceCookieName(env: Record<string, string | undefined> = process.env): string {
  return `${isDeployment(env) ? "__Host-" : ""}leal_staff_device`;
}

/** 400 days, the longest a browser keeps a cookie. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

export async function sleepUntil(deadline: number) {
  const wait = deadline - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
}
