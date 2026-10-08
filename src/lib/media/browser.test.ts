import { describe, expect, it } from "vitest";
import { checkPhoto, checkVideo, fitWithin } from "./browser";

// Spec 0003 AC-5: checks that run in the admin's browser before anything is uploaded.

const MB = 1024 * 1024;

describe("checkPhoto", () => {
  it("accepts JPEG, PNG, and WebP up to 15 MB as picked", () => {
    expect(checkPhoto({ type: "image/jpeg", size: 15 * MB })).toBeNull();
    expect(checkPhoto({ type: "image/png", size: 1 })).toBeNull();
    expect(checkPhoto({ type: "image/webp", size: 1 })).toBeNull();
  });

  it("refuses HEIC, SVG, GIF, and anything over 15 MB before upload", () => {
    expect(checkPhoto({ type: "image/heic", size: 1 })).toBe("unsupported_photo");
    expect(checkPhoto({ type: "image/svg+xml", size: 1 })).toBe("unsupported_photo");
    expect(checkPhoto({ type: "image/gif", size: 1 })).toBe("unsupported_photo");
    expect(checkPhoto({ type: "", size: 1 })).toBe("unsupported_photo");
    expect(checkPhoto({ type: "image/jpeg", size: 15 * MB + 1 })).toBe("photo_too_big");
  });
});

describe("checkVideo", () => {
  it("accepts MP4 up to 25 MB only", () => {
    expect(checkVideo({ type: "video/mp4", size: 25 * MB })).toBeNull();
    expect(checkVideo({ type: "video/quicktime", size: 1 })).toBe("unsupported_video");
    expect(checkVideo({ type: "video/mp4", size: 25 * MB + 1 })).toBe("video_too_big");
  });
});

describe("fitWithin", () => {
  it("shrinks the long edge to the limit and never enlarges", () => {
    expect(fitWithin(4800, 3600, 2400)).toEqual({ width: 2400, height: 1800 });
    expect(fitWithin(3000, 6000, 2400)).toEqual({ width: 1200, height: 2400 });
    expect(fitWithin(800, 600, 2400)).toEqual({ width: 800, height: 600 });
  });
});
