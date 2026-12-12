import "server-only";
import { createHash, createHmac } from "node:crypto";
import { type R2Location, r2Location } from "./r2-location";

// Cloudflare R2 door (rule 4; spec 0021): the one module that reads the R2 keys and signs requests
// to R2's S3 compatible API. Requests are signed with AWS Signature Version 4 as query parameters (a
// presigned URL), so a browser uploads one exact object without ever seeing a key, and the server
// uses the same URLs for HEAD and DELETE. No SDK: node:crypto only.
//
// Keys (server only, never NEXT_PUBLIC_): R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY (an R2 API token
// with Object Read & Write on the one bucket). Where the bucket is: ./r2-location.ts. Public reads go
// through the bucket's public address (NEXT_PUBLIC_MEDIA_BASE_URL), never through this module.

export type R2Settings = R2Location & { accessKeyId: string; secretAccessKey: string };

/** Media storage is not configured on this deployment: uploads are refused, reads still work. */
export class R2NotConfiguredError extends Error {
  constructor() {
    super("R2 storage is not configured.");
    this.name = "R2NotConfiguredError";
  }
}

export function r2Settings(env: Record<string, string | undefined> = process.env): R2Settings {
  const location = r2Location(env);
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  if (!location || !accessKeyId || !secretAccessKey) throw new R2NotConfiguredError();
  return { ...location, accessKeyId, secretAccessKey };
}

/** RFC 3986 encoding as SigV4 wants it; `/` kept in object paths. */
function encode(value: string, keepSlash = false): string {
  const encoded = encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return keepSlash ? encoded.replaceAll("%2F", "/") : encoded;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmac(key: Buffer | string, value: string): Buffer {
  return createHmac("sha256", key).update(value, "utf8").digest();
}

function amzDate(now: Date): { date: string; stamp: string } {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  return { date: stamp.slice(0, 8), stamp };
}

/**
 * Generic SigV4 query signing. Exported for the test against AWS's published example; the app
 * calls presignR2Url.
 */
export function presignSigV4(input: {
  method: string;
  /** Host with its port when not the default, e.g. `127.0.0.1:55321`. */
  host: string;
  path: string;
  region: string;
  service: string;
  accessKeyId: string;
  secretAccessKey: string;
  expiresSeconds: number;
  now: Date;
  protocol?: "https:" | "http:";
  query?: Record<string, string>;
  headers?: Record<string, string>;
}): string {
  if (!Number.isInteger(input.expiresSeconds) || input.expiresSeconds < 1) {
    throw new Error("A signed URL needs a positive whole number of seconds.");
  }
  if (input.expiresSeconds > 604800) throw new Error("A signed URL lasts at most 7 days.");
  const { date, stamp } = amzDate(input.now);
  const scope = `${date}/${input.region}/${input.service}/aws4_request`;

  const headers: Record<string, string> = { host: input.host };
  for (const [name, value] of Object.entries(input.headers ?? {})) {
    headers[name.toLowerCase()] = value.trim().replace(/\s+/g, " ");
  }
  const headerNames = Object.keys(headers).sort();
  const signedHeaders = headerNames.join(";");

  const query: Record<string, string> = {
    ...input.query,
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${input.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(input.expiresSeconds),
    "X-Amz-SignedHeaders": signedHeaders,
  };
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((name) => `${encode(name)}=${encode(query[name] ?? "")}`)
    .join("&");

  const canonicalPath = encode(input.path, true);
  const canonicalRequest = [
    input.method,
    canonicalPath,
    canonicalQuery,
    headerNames.map((name) => `${name}:${headers[name]}\n`).join(""),
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${input.secretAccessKey}`, date), input.region), input.service),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(stringToSign, "utf8").digest("hex");
  const protocol = input.protocol ?? "https:";
  return `${protocol}//${input.host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

/** An object key as the app writes them: no leading slash, no `..`, no control characters. */
export function isSafeKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 512 &&
    !key.startsWith("/") &&
    !key.split("/").includes("..") &&
    !/[\u0000-\u001f\u007f]/.test(key)
  );
}

export type PresignInput = {
  method: "GET" | "HEAD" | "PUT" | "DELETE";
  /** Object key, e.g. `trips/<id>/<name>.jpg`. */
  key: string;
  expiresSeconds: number;
  /**
   * Headers the request must carry exactly, signed with the URL: a PUT signed with `content-type`
   * and `content-length` is refused for any other type or size.
   */
  headers?: Record<string, string>;
  now?: Date;
};

/** A presigned URL for one request to the configured bucket (path style). */
export function presignR2Url(input: PresignInput, settings: R2Settings = r2Settings()): string {
  if (!isSafeKey(input.key)) throw new Error("Refused an unsafe object key.");
  const prefix = settings.endpoint.pathname.replace(/\/+$/, "");
  return presignSigV4({
    method: input.method,
    host: settings.endpoint.host,
    protocol: settings.endpoint.protocol === "http:" ? "http:" : "https:",
    path: `${prefix}/${settings.bucket}/${input.key}`,
    region: settings.region,
    service: "s3",
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    expiresSeconds: input.expiresSeconds,
    now: input.now ?? new Date(),
    headers: input.headers,
  });
}

/** Files are never replaced (keys are never reused), so they may be cached for a year. */
export const MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * How long a browser has to start an upload after the server signed it (it starts at once). The
 * database keeps every reservation for 30 minutes (private.media_release_hold), well past this.
 */
export const UPLOAD_URL_SECONDS = 5 * 60;

export type SignedUpload = { url: string; headers: Record<string, string> };

/**
 * A PUT the browser can send once, for exactly this key, type, and size. The browser sends the
 * returned headers as they are; it sets Content-Length itself from the body. `If-None-Match: *` is
 * signed too: R2 writes only when no object has the key (atomically), so the URL can never replace
 * a file once it is stored (security review 2026-12-12).
 */
export function signUpload(
  key: string,
  contentType: string,
  byteSize: number,
  settings: R2Settings = r2Settings(),
  now: Date = new Date(),
): SignedUpload {
  if (!Number.isSafeInteger(byteSize) || byteSize < 1) throw new Error("Refused an empty upload.");
  const headers = {
    "content-type": contentType,
    "cache-control": MEDIA_CACHE_CONTROL,
    "if-none-match": "*",
  };
  const url = presignR2Url(
    {
      method: "PUT",
      key,
      expiresSeconds: UPLOAD_URL_SECONDS,
      headers: { ...headers, "content-length": String(byteSize) },
      now,
    },
    settings,
  );
  return { url, headers };
}

export type StoredObject = {
  size: number;
  contentType: string | null;
  /** Set only when the uploader added the header; the site never does. */
  contentEncoding: string | null;
  contentDisposition: string | null;
};

/** Size, type, and the served headers the site never sets, or null when it does not exist. */
export async function headR2Object(
  key: string,
  settings: R2Settings = r2Settings(),
): Promise<StoredObject | null> {
  const response = await fetch(
    presignR2Url({ method: "HEAD", key, expiresSeconds: 60 }, settings),
    { method: "HEAD", cache: "no-store" },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`R2 HEAD failed (${response.status}).`);
  const size = Number(response.headers.get("content-length"));
  return {
    size: Number.isSafeInteger(size) ? size : -1,
    contentType: response.headers.get("content-type"),
    contentEncoding: response.headers.get("content-encoding"),
    contentDisposition: response.headers.get("content-disposition"),
  };
}

/** Deletes one object; a missing object counts as deleted (S3 semantics). */
export async function deleteR2Object(
  key: string,
  settings: R2Settings = r2Settings(),
): Promise<void> {
  const response = await fetch(
    presignR2Url({ method: "DELETE", key, expiresSeconds: 60 }, settings),
    { method: "DELETE", cache: "no-store" },
  );
  if (!response.ok && response.status !== 404) {
    throw new Error(`R2 DELETE failed (${response.status}).`);
  }
}
