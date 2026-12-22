import { afterEach, describe, expect, it, vi } from "vitest";
import { putUpload } from "./upload";

// Spec 0027 (slice review): the browser PUTs the file with exactly the headers the server signed,
// and never sends cookies to the storage host.

const ticket = {
  path: "trips/t/p.jpg",
  url: "https://acct.r2.cloudflarestorage.com/leal-media/trips/t/p.jpg?X-Amz-Signature=s",
  headers: { "content-type": "image/jpeg", "cache-control": "public", "if-none-match": "*" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("putUpload", () => {
  it("sends the body with the signed headers and no credentials", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const body = new Blob(["x"], { type: "image/jpeg" });
    expect(await putUpload(ticket, body)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(ticket.url, {
      method: "PUT",
      body,
      headers: ticket.headers,
      credentials: "omit",
    });
  });

  it("reports a refused upload (a wrong size, or a key already stored: 412)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 412 })),
    );
    expect(await putUpload(ticket, new Blob(["x"]))).toBe(false);
  });

  it("reports a network failure without throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    expect(await putUpload(ticket, new Blob(["x"]))).toBe(false);
  });
});
