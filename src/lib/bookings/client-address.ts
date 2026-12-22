import "server-only";
import { createHmac } from "node:crypto";
import { BlockList, isIP, isIPv4, isIPv6 } from "node:net";
import { appHmacSecret } from "./tokens";

// The visitor's network address for the Reserve Now limits (spec 0004 AC-12). Vercel sets
// x-real-ip and x-forwarded-for from the connection; behind Cloudflare see rawClientAddress; locally
// neither is set. The address is never
// stored: only a keyed hash, and an IPv6 address only by its first 64 bits (one household or phone
// usually owns a whole /64, so the limit would be trivial to dodge otherwise).

type HeaderReader = { get(name: string): string | null };

// Cloudflare's published edge ranges (https://www.cloudflare.com/ips/, last changed 2023-09-28).
// With Cloudflare in front of the Node host (owner 2026-12-21), the connection comes from one of these
// and the visitor's address is in CF-Connecting-IP. That header is trusted only when the request
// really came through Cloudflare: anyone can send it straight to the origin.
const CLOUDFLARE_V4 = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
];
const CLOUDFLARE_V6 = [
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];

const cloudflare = new BlockList();
for (const range of CLOUDFLARE_V4) {
  const [net = "", bits = "32"] = range.split("/");
  cloudflare.addSubnet(net, Number(bits), "ipv4");
}
for (const range of CLOUDFLARE_V6) {
  const [net = "", bits = "128"] = range.split("/");
  cloudflare.addSubnet(net, Number(bits), "ipv6");
}

/** True when the address is one of Cloudflare's edge servers. */
export function isCloudflareAddress(raw: string | undefined): boolean {
  const address = raw?.trim().replace(/^\[|\]$/g, "");
  if (!address) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return cloudflare.check(mapped, "ipv4");
  const family = isIP(address);
  if (family === 4) return cloudflare.check(address, "ipv4");
  if (family === 6) return cloudflare.check(address, "ipv6");
  return false;
}

/**
 * The visitor's address, for Turnstile's `remoteip` and the limits. Vercel sets x-real-ip and
 * x-forwarded-for from the connection. Behind Cloudflare (the Node host) the connecting address, in
 * x-real-ip or as the last x-forwarded-for hop, is Cloudflare's, so CF-Connecting-IP is used instead;
 * without that check every visitor would share one Cloudflare address and one limit.
 */
export function rawClientAddress(headers: HeaderReader): string {
  const real = headers.get("x-real-ip")?.trim();
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  const viaCloudflare = isCloudflareAddress(real) || isCloudflareAddress(hops.at(-1));
  if (viaCloudflare) {
    const visitor = headers.get("cf-connecting-ip")?.trim();
    if (visitor && isIP(visitor)) return visitor;
  }
  if (real) return real;
  return hops[0] || "127.0.0.1";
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
