import { describe, expect, it } from "vitest";
import { AGENCY_MEDIA_LIMITS } from "@/lib/agencies/schemas";
import { MEDIA_LIMITS } from "@/lib/trips/schemas";

// Owner 2026-12-12. The database guards hold the same numbers (migration `media_limits`, pgTAP 021,
// 023, 080, 081): change both together.
describe("media limits", () => {
  it("lets a trip hold 15 photos and 3 videos", () => {
    expect(MEDIA_LIMITS).toEqual({ photo: 15, video: 3 });
  });

  it("lets an agency hold 25 photos and 5 videos", () => {
    expect(AGENCY_MEDIA_LIMITS).toEqual({ photo: 25, video: 5 });
  });
});
