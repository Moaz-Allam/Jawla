import { describe, expect, it } from "vitest";
import { addressKey, clientHash, isCloudflareAddress, rawClientAddress } from "./client-address";

// Spec 0004 AC-12: the address behind Reserve Now limits, stored only as a keyed hash; IPv6 by its
// first 64 bits.

const headers = (values: Record<string, string>) => new Headers(values);

describe("rawClientAddress", () => {
  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(
      rawClientAddress(headers({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "198.51.100.1" })),
    ).toBe("203.0.113.7");
    expect(rawClientAddress(headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe(
      "198.51.100.1",
    );
  });

  it("is 127.0.0.1 locally, where neither header is set", () => {
    expect(rawClientAddress(headers({}))).toBe("127.0.0.1");
  });

  // Owner 2026-12-21: Cloudflare in front of the Node host.
  it("uses CF-Connecting-IP when the connection comes from Cloudflare", () => {
    expect(
      rawClientAddress(headers({ "x-real-ip": "172.70.1.2", "cf-connecting-ip": "203.0.113.7" })),
    ).toBe("203.0.113.7");
    expect(
      rawClientAddress(
        headers({
          "x-forwarded-for": "203.0.113.7, 2a06:98c1::5",
          "cf-connecting-ip": "2001:db8:1:2::9",
        }),
      ),
    ).toBe("2001:db8:1:2::9");
  });

  it("ignores CF-Connecting-IP sent straight to the origin", () => {
    expect(
      rawClientAddress(headers({ "x-real-ip": "198.51.100.1", "cf-connecting-ip": "203.0.113.7" })),
    ).toBe("198.51.100.1");
    expect(
      rawClientAddress(
        headers({ "x-forwarded-for": "104.16.0.1, 198.51.100.1", "cf-connecting-ip": "1.2.3.4" }),
      ),
    ).toBe("104.16.0.1");
  });

  it("falls back to the usual headers when CF-Connecting-IP is missing or not an address", () => {
    expect(rawClientAddress(headers({ "x-real-ip": "172.70.1.2" }))).toBe("172.70.1.2");
    expect(
      rawClientAddress(headers({ "x-real-ip": "172.70.1.2", "cf-connecting-ip": "nonsense" })),
    ).toBe("172.70.1.2");
  });
});

describe("isCloudflareAddress", () => {
  it("knows Cloudflare's edge ranges, IPv4, mapped IPv4, and IPv6", () => {
    expect(isCloudflareAddress("104.16.0.1")).toBe(true);
    expect(isCloudflareAddress("::ffff:162.158.10.1")).toBe(true);
    expect(isCloudflareAddress("2606:4700:10::1")).toBe(true);
    expect(isCloudflareAddress("203.0.113.7")).toBe(false);
    expect(isCloudflareAddress("2001:db8::1")).toBe(false);
    expect(isCloudflareAddress("not-an-ip")).toBe(false);
    expect(isCloudflareAddress(undefined)).toBe(false);
  });
});

describe("addressKey", () => {
  it("keeps an IPv4 address whole", () => {
    expect(addressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(addressKey("::ffff:203.0.113.7")).toBe("203.0.113.7");
  });

  it("cuts an IPv6 address to its /64, however it is written", () => {
    const key = "2001:db8:1:2::/64";
    expect(addressKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe(key);
    expect(addressKey("2001:0db8:0001:0002:0000:0000:0000:0001")).toBe(key);
    expect(addressKey("2001:db8:1:2::1")).toBe(key);
    expect(addressKey("[2001:db8:1:2::99]")).toBe(key);
    expect(addressKey("2001:db8:1:2::1%eth0")).toBe(key);
    expect(addressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(addressKey("::1")).toBe("0:0:0:0::/64");
  });

  it("two phones on one /64 share a key, different networks do not", () => {
    expect(addressKey("2001:db8:1:2::a")).toBe(addressKey("2001:db8:1:2::b"));
    expect(addressKey("2001:db8:1:3::a")).not.toBe(addressKey("2001:db8:1:2::a"));
  });
});

describe("clientHash", () => {
  const secret = "s".repeat(40);

  it("is a 64 character hex HMAC, never the address itself", () => {
    const hash = clientHash("203.0.113.7", secret);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain("203");
  });

  it("depends on the address and the secret", () => {
    expect(clientHash("203.0.113.7", secret)).toBe(clientHash("203.0.113.7", secret));
    expect(clientHash("203.0.113.8", secret)).not.toBe(clientHash("203.0.113.7", secret));
    expect(clientHash("203.0.113.7", "t".repeat(40))).not.toBe(clientHash("203.0.113.7", secret));
  });
});
