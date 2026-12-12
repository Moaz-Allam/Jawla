import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  isSafeKey,
  MEDIA_CACHE_CONTROL,
  presignR2Url,
  presignSigV4,
  R2NotConfiguredError,
  r2Settings,
  signUpload,
} from "./r2";
import { r2Location, r2UploadOrigin } from "./r2-location";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const settings = {
  endpoint: new URL(`https://${ACCOUNT}.r2.cloudflarestorage.com`),
  region: "auto",
  bucket: "leal-media",
  accessKeyId: "AKIDEXAMPLE",
  secretAccessKey: "secret-example",
};
const now = new Date("2026-12-12T10:00:00Z");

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
      now,
    };
    expect(() => presignSigV4({ ...base, expiresSeconds: 604801 })).toThrow();
    expect(() => presignSigV4({ ...base, expiresSeconds: 0 })).toThrow();
  });
});

describe("presignR2Url", () => {
  it("signs a path style URL on the account's R2 endpoint in region auto", () => {
    const url = new URL(
      presignR2Url(
        { method: "GET", key: "trips/a b/photo.jpg", expiresSeconds: 60, now },
        settings,
      ),
    );
    expect(url.host).toBe(`${ACCOUNT}.r2.cloudflarestorage.com`);
    expect(url.pathname).toBe("/leal-media/trips/a%20b/photo.jpg");
    expect(url.searchParams.get("X-Amz-Credential")).toBe(
      "AKIDEXAMPLE/20261212/auto/s3/aws4_request",
    );
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps a local stand-in's scheme, port, and path prefix", () => {
    const local = {
      ...settings,
      endpoint: new URL("http://127.0.0.1:55321/storage/v1/s3"),
      region: "local",
      bucket: "media",
    };
    const url = new URL(
      presignR2Url({ method: "HEAD", key: "trips/t/p.jpg", expiresSeconds: 60, now }, local),
    );
    expect(url.origin).toBe("http://127.0.0.1:55321");
    expect(url.pathname).toBe("/storage/v1/s3/media/trips/t/p.jpg");
  });

  it("refuses unsafe keys", () => {
    for (const key of ["", "/abs", "trips/../x", "a\nb"]) {
      expect(isSafeKey(key)).toBe(false);
      expect(() =>
        presignR2Url({ method: "GET", key, expiresSeconds: 60, now }, settings),
      ).toThrow();
    }
    expect(isSafeKey("trips/t/e-poster.jpg")).toBe(true);
  });
});

describe("signUpload", () => {
  it("signs the type, the exact size, the cache header, and create-only, and returns the headers to send", () => {
    const upload = signUpload("trips/t/p.jpg", "image/jpeg", 1234, settings, now);
    const url = new URL(upload.url);
    // Security review 2026-12-12: if-none-match is signed, so the URL never replaces a stored file.
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "cache-control;content-length;content-type;host;if-none-match",
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(upload.headers).toEqual({
      "content-type": "image/jpeg",
      "cache-control": MEDIA_CACHE_CONTROL,
      "if-none-match": "*",
    });
    const other = new URL(signUpload("trips/t/p.jpg", "image/jpeg", 1235, settings, now).url);
    expect(other.searchParams.get("X-Amz-Signature")).not.toBe(
      url.searchParams.get("X-Amz-Signature"),
    );
  });

  it("refuses an empty upload", () => {
    expect(() => signUpload("trips/t/p.jpg", "image/jpeg", 0, settings, now)).toThrow();
  });
});

describe("r2Settings and r2Location", () => {
  const env = {
    R2_ACCOUNT_ID: ACCOUNT,
    R2_ACCESS_KEY_ID: "a",
    R2_SECRET_ACCESS_KEY: "s",
    R2_BUCKET: "leal-media",
  };

  it("reports storage as not configured when a setting is missing", () => {
    expect(() => r2Settings({ ...env, R2_SECRET_ACCESS_KEY: "" })).toThrow(R2NotConfiguredError);
    expect(() => r2Settings({ ...env, R2_BUCKET: undefined })).toThrow(R2NotConfiguredError);
    expect(r2Location({})).toBeNull();
    expect(r2UploadOrigin({})).toBeNull();
  });

  it("builds the R2 endpoint from the account id", () => {
    const resolved = r2Settings(env);
    expect(resolved.endpoint.href).toBe(`https://${ACCOUNT}.r2.cloudflarestorage.com/`);
    expect(resolved.region).toBe("auto");
    expect(r2UploadOrigin(env)).toBe(`https://${ACCOUNT}.r2.cloudflarestorage.com`);
  });

  it("takes an endpoint override and region for the local stand-in", () => {
    const local = r2Location({
      R2_ENDPOINT: "http://127.0.0.1:55321/storage/v1/s3",
      R2_REGION: "local",
      R2_BUCKET: "media",
    });
    expect(local?.endpoint.origin).toBe("http://127.0.0.1:55321");
    expect(local?.region).toBe("local");
  });

  it("refuses a malformed account id, bucket name, or endpoint", () => {
    expect(() => r2Settings({ ...env, R2_ACCOUNT_ID: "nope" })).toThrow();
    expect(() => r2Settings({ ...env, R2_BUCKET: "Bad_Name" })).toThrow();
    expect(() => r2Location({ R2_ENDPOINT: "ftp://example.com", R2_BUCKET: "media" })).toThrow();
  });
});
