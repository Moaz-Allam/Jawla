import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ connection: async () => undefined }));
const key = vi.fn<() => string | null>();
vi.mock("@/lib/seo/indexnow", () => ({ indexNowKey: () => key() }));

// Spec 0018 AC-14: the key file shows the valid key as plain text, and is a 404 without one.

describe("GET /indexnow-key.txt", () => {
  beforeEach(() => key.mockReset());

  it("returns the key as plain text", async () => {
    key.mockReturnValue("0123456789abcdef0123456789abcdef");
    const { GET } = await import("./route");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await response.text()).toBe("0123456789abcdef0123456789abcdef");
  });

  it("is a 404 without a valid key", async () => {
    key.mockReturnValue(null);
    const { GET } = await import("./route");
    const response = await GET();
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("0123");
  });
});
