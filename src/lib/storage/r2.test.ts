import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { presignR2Url, presignSigV4, r2Settings, R2NotConfiguredError } from "./r2";

const settings = {
  accountId: "0123456789abcdef0123456789abcdef",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "secret-example",
  bucket: "leal-media",
};

describe("presignSigV4", () => {
  it("matches AWS's published presigned URL example (S3 SigV4 docs)", () => {
    const url = presignSigV4({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
      service: "s3",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      expiresSeconds: 86400,
      now: new Date("2013-05-24T00:00:00Z"),
    });
    expect(url).toBe(
      "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
        "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
        "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
        "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("refuses an expiry over 7 days or below a second", () => {
    const base = {
      method: "GET",
      host: "h",
      path: "/k",
      region: "auto",
      service: "s3",
      accessKeyId: "a",
      secretAccessKey: "s",
      now: new Date(),
    };
    expect(() => presignSigV4({ ...base, expiresSeconds: 604801 })).toThrow();
    expect(() => presignSigV4({ ...base, expiresSeconds: 0 })).toThrow();
  });
});

describe("presignR2Url", () => {
  const now = new Date("2026-12-12T10:00:00Z");

  it("signs a path style URL on the account's R2 endpoint in region auto", () => {
    const url = new URL(
      presignR2Url(
        { method: "GET", key: "trips/a b/photo.jpg", expiresSeconds: 60, now },
        settings,
      ),
    );
    expect(url.host).toBe(`${settings.accountId}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe("/leal-media/trips/a%20b/photo.jpg");
    expect(url.searchParams.get("X-Amz-Credential")).toBe(
      "AKIDEXAMPLE/20261212/auto/s3/aws4_request",
    );
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("signs the content type and length of an upload, so another type or size is refused", () => {
    const url = new URL(
      presignR2Url(
        {
          method: "PUT",
          key: "trips/t/p.jpg",
          expiresSeconds: 300,
          headers: { "Content-Type": "image/jpeg", "Content-Length": "1234" },
          now,
        },
        settings,
      ),
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe("content-length;content-type;host");
    const other = new URL(
      presignR2Url(
        {
          method: "PUT",
          key: "trips/t/p.jpg",
          expiresSeconds: 300,
          headers: { "Content-Type": "image/jpeg", "Content-Length": "1235" },
          now,
        },
        settings,
      ),
    );
    expect(other.searchParams.get("X-Amz-Signature")).not.toBe(
      url.searchParams.get("X-Amz-Signature"),
    );
  });

  it("refuses unsafe keys", () => {
    for (const key of ["/abs", "trips/../x", "a\nb"]) {
      expect(() =>
        presignR2Url({ method: "GET", key, expiresSeconds: 60, now }, settings),
      ).toThrow();
    }
  });
});

describe("r2Settings", () => {
  it("reports storage as not configured when a setting is missing", () => {
    expect(() => r2Settings({ R2_ACCOUNT_ID: settings.accountId })).toThrow(R2NotConfiguredError);
  });

  it("refuses a malformed account id or bucket name", () => {
    const env = {
      R2_ACCOUNT_ID: settings.accountId,
      R2_ACCESS_KEY_ID: "a",
      R2_SECRET_ACCESS_KEY: "s",
      R2_BUCKET: "leal-media",
    };
    expect(r2Settings(env).bucket).toBe("leal-media");
    expect(() => r2Settings({ ...env, R2_ACCOUNT_ID: "nope" })).toThrow();
    expect(() => r2Settings({ ...env, R2_BUCKET: "Bad_Name" })).toThrow();
  });
});
