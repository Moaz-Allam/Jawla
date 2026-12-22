import { describe, expect, it } from "vitest";
// @ts-expect-error plain Node script without type declarations
import { cloudR2Settings, presign } from "./lib/r2.mjs";

// Spec 0027: the owner scripts sign R2 requests with their own copy of the app's SigV4 signer
// (src/lib/storage/r2.ts); both are checked against AWS's published example.

describe("scripts/lib/r2.mjs", () => {
  it("matches AWS's published presigned URL example (S3 SigV4 docs)", () => {
    const url = presign({
      method: "GET",
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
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

  it("refuses incomplete cloud settings before anything changes, naming only the variables", () => {
    const saved = { ...process.env };
    try {
      process.env.R2_ACCOUNT_ID = "not-an-account";
      process.env.R2_BUCKET = "leal-media";
      process.env.R2_ACCESS_KEY_ID = "id";
      process.env.R2_SECRET_ACCESS_KEY = "";
      expect(() => cloudR2Settings(undefined)).toThrow(
        "Missing or invalid R2 settings: R2_ACCOUNT_ID, R2_SECRET_ACCESS_KEY (spec 0027).",
      );
    } finally {
      process.env = saved;
    }
  });
});
