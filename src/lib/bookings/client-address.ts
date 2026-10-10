import "server-only";
import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { appHmacSecret } from "./tokens";

// The visitor's network address for the Reserve Now limits (spec 0004 AC-12). Vercel sets
// x-real-ip and x-forwarded-for from the connection; locally neither is set. The address is never
// stored: only a keyed hash, and an IPv6 address only by its first 64 bits (one household or phone
// usually owns a whole /64, so the limit would be trivial to dodge otherwise).

type HeaderReader = { get(name: string): string | null };

/** The address as Vercel reports it, for Turnstile's `remoteip`. */
export function rawClientAddress(headers: HeaderReader): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "127.0.0.1";
}

/** IPv4 as is; IPv6 as its /64 prefix (`2001:db8:1:2::/64`); anything else lowercased. */
export function addressKey(raw: string): string {
  const address = raw
    .trim()
    .replace(/^\[|\]$/g, "")
    .replace(/%.*$/, "");
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped?.[1] && isIPv4(mapped[1])) return mapped[1];
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return address.toLowerCase();

  const [head = "", tail] = address.split("::");
  const groups = (part: string) =>
    part === ""
      ? []
      : part.split(":").flatMap((group) => (group.includes(".") ? ["0", "0"] : [group]));
  const headGroups = groups(head);
  const tailGroups = tail === undefined ? [] : groups(tail);
  const full =
    tail === undefined
      ? headGroups
      : [
          ...headGroups,
          ...Array<string>(8 - headGroups.length - tailGroups.length).fill("0"),
          ...tailGroups,
        ];
  return `${full
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

/** HMAC-SHA256 of the address key, hex: the only form an address is ever stored in. */
export function clientHash(key: string, secret: string = appHmacSecret()): string {
  return createHmac("sha256", secret).update(`client-ip:v1:${key}`).digest("hex");
}
