import { describe, expect, it } from "vitest";
import { SHARE_IMAGE } from "@/lib/seo/share-image";
import { dynamic, GET } from "./route";

// Spec 0018 follow up (Ahrefs audit 2026-12-07): the share image every photo-less page points to.

describe("GET /share-image.png", () => {
  it("is drawn once at build time as a 1200 by 630 PNG", async () => {
    expect(dynamic).toBe("force-static");
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    const bytes = new Uint8Array(await response.arrayBuffer());
    // The PNG signature, then the IHDR chunk's width and height.
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const header = new DataView(bytes.buffer, bytes.byteOffset);
    expect(header.getUint32(16)).toBe(SHARE_IMAGE.width);
    expect(header.getUint32(20)).toBe(SHARE_IMAGE.height);
  });
});
