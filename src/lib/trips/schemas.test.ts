import { describe, expect, it } from "vitest";
import { firstIssueCode } from "@/lib/auth/schemas";
import {
  addTripMediaSchema,
  createTripSchema,
  durationSchema,
  egpToPiasters,
  isTripMediaPath,
  prepareMediaUploadSchema,
  type UpdateTripInput,
  updateMediaCaptionSchema,
  updateTripSchema,
} from "./schemas";

// Spec 0003 AC-2, AC-3, AC-5, rule 2: trip inputs are validated on the server with the same rules
// the database enforces.

const TRIP_ID = "c0000000-0000-4000-8000-000000000001";
const DEST_ID = "f0000000-0000-4000-8000-000000000001";
const AGENCY_ID = "a0000000-0000-4000-8000-000000000001";
const FILE = "e0000000-0000-4000-8000-000000000001";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

function editor(overrides: Partial<UpdateTripInput> = {}): UpdateTripInput {
  return {
    id: TRIP_ID,
    title: " Blue Hole snorkel ",
    slug: " Blue-Hole ",
    destinationId: DEST_ID,
    summary: "",
    description: "",
    titleAr: "",
    summaryAr: "",
    descriptionAr: "",
    pricePerPersonEgp: "",
    duration: { mode: "none" },
    inclusions: {
      transport: "included",
      guide: "",
      meals: "not_included",
      accommodation: null,
      equipment: "",
      entry_tickets: "",
    },
    includedOther: [],
    notIncludedOther: [],
    notes: [],
    itinerary: [],
    extraCosts: [],
    pickupArea: "",
    pickupInstructions: "",
    departureLocation: "",
    transportToDestination: "",
    transportAtDestination: "",
    meetingPointMapUrl: "",
    audience: [],
    minAge: "",
    isFeatured: false,
    unlimitedSeats: false,
    ...overrides,
  };
}

describe("egpToPiasters", () => {
  it("stores whole EGP as integer piasters", () => {
    expect(egpToPiasters(1500)).toBe(150000);
    expect(egpToPiasters(1)).toBe(100);
  });
});

describe("createTripSchema (AC-2)", () => {
  it("trims the title and trims and lowercases the slug", () => {
    expect(
      createTripSchema.parse({
        agencyId: AGENCY_ID,
        destinationId: DEST_ID,
        title: "  Blue Hole  ",
        slug: " Blue-Hole ",
      }),
    ).toEqual({
      agencyId: AGENCY_ID,
      destinationId: DEST_ID,
      title: "Blue Hole",
      slug: "blue-hole",
    });
  });

  it("refuses a missing or long title and a bad slug", () => {
    const base = { agencyId: AGENCY_ID, destinationId: DEST_ID, slug: "x" };
    expect(code(createTripSchema.safeParse({ ...base, title: "  " }))).toBe("invalid_title");
    expect(code(createTripSchema.safeParse({ ...base, title: "a".repeat(121) }))).toBe(
      "invalid_title",
    );
    expect(code(createTripSchema.safeParse({ ...base, title: "T", slug: "blue hole" }))).toBe(
      "invalid_slug",
    );
    expect(code(createTripSchema.safeParse({ ...base, title: "T", agencyId: "" }))).toBe(
      "invalid_agency",
    );
  });
});

describe("updateTripSchema: Arabic text (spec 0018 AC-11)", () => {
  it("saves the optional Arabic fields trimmed, with empty as null", () => {
    const { row } = updateTripSchema.parse(
      editor({
        titleAr: "  رحلة الغطس في الثقب الأزرق ",
        summaryAr: "",
        descriptionAr: "السطر الأول\r\n\r\nالسطر الثاني",
      }),
    );
    expect(row).toMatchObject({
      title_ar: "رحلة الغطس في الثقب الأزرق",
      summary_ar: null,
      description_ar: "السطر الأول\n\nالسطر الثاني",
    });
  });

  it("clears an Arabic field saved as blank space", () => {
    const { row } = updateTripSchema.parse(editor({ titleAr: "   ", summaryAr: "\n" }));
    expect(row).toMatchObject({ title_ar: null, summary_ar: null });
  });

  it("refuses Arabic text with no letter or with direction override characters (security review)", () => {
    for (const titleAr of ["\u200f\u200f", "\u202eرحلة", "رحلة\u2066"]) {
      expect(code(updateTripSchema.safeParse(editor({ titleAr })))).toBe("invalid_title_ar");
    }
    expect(code(updateTripSchema.safeParse(editor({ summaryAr: "123" })))).toBe(
      "invalid_summary_ar",
    );
    expect(code(updateTripSchema.safeParse(editor({ descriptionAr: "\u202d" })))).toBe(
      "invalid_description_ar",
    );
    // A right to left mark beside a letter is ordinary Arabic typing.
    expect(updateTripSchema.safeParse(editor({ titleAr: "رحلة\u200f 2" })).success).toBe(true);
  });

  it("limits the Arabic fields to the English fields' lengths", () => {
    expect(code(updateTripSchema.safeParse(editor({ titleAr: "ع".repeat(121) })))).toBe(
      "invalid_title_ar",
    );
    expect(code(updateTripSchema.safeParse(editor({ summaryAr: "ع".repeat(161) })))).toBe(
      "invalid_summary_ar",
    );
    expect(code(updateTripSchema.safeParse(editor({ descriptionAr: "ع".repeat(5001) })))).toBe(
      "invalid_description_ar",
    );
    const atLimits = updateTripSchema.safeParse(
      editor({
        titleAr: "ع".repeat(120),
        summaryAr: "ع".repeat(160),
        descriptionAr: "ع".repeat(5000),
      }),
    );
    expect(atLimits.success).toBe(true);
  });
});

describe("updateTripSchema (AC-3)", () => {
  it("maps the editor to the database row: empty text is null, prices in piasters", () => {
    const { id, row } = updateTripSchema.parse(
      editor({
        summary: "  Snorkel the reef  ",
        description: "Line one\r\n\r\nLine two",
        pricePerPersonEgp: "1,500",
        pickupArea: " Lighthouse ",
      }),
    );
    expect(id).toBe(TRIP_ID);
    expect(row).toMatchObject({
      title: "Blue Hole snorkel",
      slug: "blue-hole",
      destination_id: DEST_ID,
      summary: "Snorkel the reef",
      description: "Line one\n\nLine two",
      price_per_person_piasters: 150000,
      duration_hours: null,
      duration_days: null,
      duration_nights: null,
      incl_transport: "included",
      incl_guide: null,
      incl_meals: "not_included",
      incl_accommodation: null,
      pickup_area: "Lighthouse",
      pickup_instructions: null,
    });
  });

  it("accepts prices from 1 to 1,000,000 whole EGP only", () => {
    for (const price of ["0", "1000001", "12.5", "abc", -5]) {
      expect(code(updateTripSchema.safeParse(editor({ pricePerPersonEgp: price })))).toBe(
        "invalid_price",
      );
    }
    expect(updateTripSchema.parse(editor({ pricePerPersonEgp: 1000000 })).row).toMatchObject({
      price_per_person_piasters: 100000000,
    });
  });

  it("stores an optional child price with its age, both or neither (spec 0004 AC-8)", () => {
    expect(updateTripSchema.parse(editor()).row).toMatchObject({
      child_price_per_person_piasters: null,
      child_max_age: null,
    });
    expect(
      updateTripSchema.parse(
        editor({ pricePerPersonEgp: "1,500", childPriceEgp: "900", childMaxAge: "11" }),
      ).row,
    ).toMatchObject({ child_price_per_person_piasters: 90000, child_max_age: 11 });
    expect(code(updateTripSchema.safeParse(editor({ childPriceEgp: "900" })))).toBe(
      "child_price_incomplete",
    );
    expect(code(updateTripSchema.safeParse(editor({ childMaxAge: 11 })))).toBe(
      "child_price_incomplete",
    );
    expect(
      code(
        updateTripSchema.safeParse(
          editor({ pricePerPersonEgp: "800", childPriceEgp: "900", childMaxAge: 11 }),
        ),
      ),
    ).toBe("child_price_above_adult");
    for (const age of ["0", "18", "2.5", "abc"]) {
      expect(
        code(updateTripSchema.safeParse(editor({ childPriceEgp: "900", childMaxAge: age }))),
      ).toBe("invalid_child_age");
    }
    expect(code(updateTripSchema.safeParse(editor({ childPriceEgp: "0", childMaxAge: 11 })))).toBe(
      "invalid_child_price",
    );
  });

  it("stores transport details, a Google Maps link, the audience, and a minimum age (owner 2026-12-21)", () => {
    expect(updateTripSchema.parse(editor()).row).toMatchObject({
      departure_location: null,
      transport_to_destination: null,
      transport_at_destination: null,
      meeting_point_map_url: null,
      audience: [],
      min_age: null,
    });
    expect(
      updateTripSchema.parse(
        editor({
          departureLocation: " Cairo ",
          transportToDestination: "Minibus from Cairo",
          transportAtDestination: "4x4 cars inside Siwa",
          meetingPointMapUrl: " https://maps.app.goo.gl/AbCd123 ",
          audience: ["solo", "families", "solo"],
          minAge: "8",
        }),
      ).row,
    ).toMatchObject({
      departure_location: "Cairo",
      transport_to_destination: "Minibus from Cairo",
      transport_at_destination: "4x4 cars inside Siwa",
      meeting_point_map_url: "https://maps.app.goo.gl/AbCd123",
      audience: ["families", "solo"],
      min_age: 8,
    });
    for (const url of [
      "http://maps.app.goo.gl/x",
      "https://example.com/maps",
      "https://www.google.com.evil.example/maps",
      "https://www.google.com/search?q=x",
      "maps.app.goo.gl/x",
    ]) {
      expect(code(updateTripSchema.safeParse(editor({ meetingPointMapUrl: url })))).toBe(
        "invalid_map_url",
      );
    }
    expect(code(updateTripSchema.safeParse(editor({ audience: ["pets"] as never })))).toBe(
      "invalid_audience",
    );
    for (const age of ["0", "100", "2.5", "abc"]) {
      expect(code(updateTripSchema.safeParse(editor({ minAge: age })))).toBe("invalid_min_age");
    }
    expect(
      code(updateTripSchema.safeParse(editor({ transportAtDestination: "x".repeat(501) }))),
    ).toBe("invalid_transport_at_destination");
    // A child price no child could pay (every child is under the minimum age).
    expect(
      code(
        updateTripSchema.safeParse(
          editor({
            pricePerPersonEgp: "1000",
            childPriceEgp: "500",
            childMaxAge: "11",
            minAge: "12",
          }),
        ),
      ),
    ).toBe("min_age_above_child_age");
    expect(
      updateTripSchema.safeParse(
        editor({ pricePerPersonEgp: "1000", childPriceEgp: "500", childMaxAge: "11", minAge: "6" }),
      ).success,
    ).toBe(true);
  });

  it("limits text lengths", () => {
    expect(code(updateTripSchema.safeParse(editor({ summary: "x".repeat(161) })))).toBe(
      "invalid_summary",
    );
    expect(code(updateTripSchema.safeParse(editor({ description: "x".repeat(5001) })))).toBe(
      "invalid_description",
    );
    expect(code(updateTripSchema.safeParse(editor({ pickupArea: "x".repeat(121) })))).toBe(
      "invalid_pickup_area",
    );
    expect(code(updateTripSchema.safeParse(editor({ pickupInstructions: "x".repeat(1001) })))).toBe(
      "invalid_pickup_instructions",
    );
  });

  it("keeps up to 10 other items each, dropping blank ones", () => {
    expect(
      updateTripSchema.parse(editor({ includedOther: [" Snacks ", "", "Water"] })).row
        .included_other,
    ).toEqual(["Snacks", "Water"]);
    expect(
      code(updateTripSchema.safeParse(editor({ includedOther: Array(11).fill("Item") }))),
    ).toBe("invalid_included_items");
    expect(code(updateTripSchema.safeParse(editor({ notIncludedOther: ["x".repeat(101)] })))).toBe(
      "invalid_not_included_items",
    );
  });

  it("validates itinerary steps and keeps only what was entered", () => {
    const { row } = updateTripSchema.parse(
      editor({
        itinerary: [
          { day: "", time: "", title: " Meet ", details: "" },
          { day: "1", time: "07:30", title: "Drive", details: " Two hours " },
        ],
      }),
    );
    expect(row.itinerary).toEqual([
      { title: "Meet" },
      { day: 1, time: "07:30", title: "Drive", details: "Two hours" },
    ]);
    for (const step of [
      { day: "", time: "", title: " ", details: "" },
      { day: "31", time: "", title: "T", details: "" },
      { day: "", time: "7:30", title: "T", details: "" },
      { day: "", time: "24:00", title: "T", details: "" },
      { day: "", time: "", title: "T", details: "x".repeat(501) },
    ]) {
      expect(code(updateTripSchema.safeParse(editor({ itinerary: [step] })))).toBe(
        "invalid_itinerary",
      );
    }
    expect(
      code(
        updateTripSchema.safeParse(
          editor({ itinerary: Array(31).fill({ day: "", time: "", title: "T", details: "" }) }),
        ),
      ),
    ).toBe("invalid_itinerary");
  });

  it("keeps optional activities and their price per person (spec 0025)", () => {
    const { row } = updateTripSchema.parse(
      editor({
        itinerary: [
          { day: "", time: "", title: "Kayaking", details: "", optional: true, amountEgp: "350" },
          { day: "", time: "", title: "Abu Simbel", details: "", optional: true, amountEgp: "" },
          { day: "", time: "", title: "Lunch", details: "", optional: false, amountEgp: "" },
        ],
      }),
    );
    expect(row.itinerary).toEqual([
      { title: "Kayaking", optional: true, amount_piasters: 35000 },
      { title: "Abu Simbel", optional: true },
      { title: "Lunch" },
    ]);
    for (const step of [
      { day: "", time: "", title: "Lunch", details: "", optional: false, amountEgp: "350" },
      { day: "", time: "", title: "Lunch", details: "", amountEgp: "350" },
      { day: "", time: "", title: "Balloon", details: "", optional: true, amountEgp: "0" },
      { day: "", time: "", title: "Balloon", details: "", optional: true, amountEgp: "3.5" },
    ]) {
      expect(code(updateTripSchema.safeParse(editor({ itinerary: [step] })))).toBe(
        "invalid_step_amount",
      );
    }
  });

  it("keeps up to 5 notes of up to 200 characters, dropping empty ones (spec 0025)", () => {
    expect(
      updateTripSchema.parse(editor({ notes: [" Bring a passport copy ", "", "  "] })).row.notes,
    ).toEqual(["Bring a passport copy"]);
    expect(code(updateTripSchema.safeParse(editor({ notes: Array(6).fill("Note") })))).toBe(
      "invalid_trip_notes",
    );
    expect(code(updateTripSchema.safeParse(editor({ notes: ["x".repeat(201)] })))).toBe(
      "invalid_trip_notes",
    );
  });

  it("requires an amount on mandatory extra costs and stores amounts in piasters (rule 2)", () => {
    const { row } = updateTripSchema.parse(
      editor({
        extraCosts: [
          { label: " Park fee ", mandatory: true, per: "person", amountEgp: "300" },
          { label: "Snacks", mandatory: false, per: "booking", amountEgp: "" },
        ],
      }),
    );
    expect(row.extra_costs).toEqual([
      { label: "Park fee", mandatory: true, per: "person", amount_piasters: 30000 },
      { label: "Snacks", mandatory: false, per: "booking" },
    ]);
    expect(
      code(
        updateTripSchema.safeParse(
          editor({ extraCosts: [{ label: "Fee", mandatory: true, per: "person", amountEgp: "" }] }),
        ),
      ),
    ).toBe("extra_cost_amount_required");
    expect(
      code(
        updateTripSchema.safeParse(
          editor({
            extraCosts: [
              { label: "Fee", mandatory: false, per: "group" as "person", amountEgp: "" },
            ],
          }),
        ),
      ),
    ).toBe("invalid_extra_costs");
    expect(
      code(
        updateTripSchema.safeParse(
          editor({
            extraCosts: [{ label: "Fee", mandatory: false, per: "person", amountEgp: "10.5" }],
          }),
        ),
      ),
    ).toBe("invalid_extra_cost_amount");
  });
});

describe("durationSchema (AC-3)", () => {
  it("takes hours in half hour steps from 0.5 to 24", () => {
    expect(durationSchema.parse({ mode: "hours", hours: "1.5" })).toEqual({
      duration_hours: 1.5,
      duration_days: null,
      duration_nights: null,
    });
    for (const hours of ["0", "1.25", "24.5", ""]) {
      expect(code(durationSchema.safeParse({ mode: "hours", hours }))).toBe("invalid_duration");
    }
  });

  it("takes days 1 to 30 with nights equal to days or one less, never 1 day 0 nights", () => {
    expect(durationSchema.parse({ mode: "days", days: "3", nights: "2" })).toMatchObject({
      duration_days: 3,
      duration_nights: 2,
    });
    expect(durationSchema.parse({ mode: "days", days: 1, nights: 1 })).toMatchObject({
      duration_days: 1,
      duration_nights: 1,
    });
    for (const [days, nights] of [
      [1, 0],
      [3, 1],
      [31, 30],
      [0, 0],
      [2, 3],
    ]) {
      expect(code(durationSchema.safeParse({ mode: "days", days, nights }))).toBe(
        "invalid_duration",
      );
    }
  });

  it("allows no duration while drafting", () => {
    expect(durationSchema.parse({ mode: "none", hours: "5" })).toEqual({
      duration_hours: null,
      duration_days: null,
      duration_nights: null,
    });
  });
});

describe("media inputs (AC-5)", () => {
  it("accepts only JPEG photos up to 5 MB and MP4 videos up to 25 MB after shrinking", () => {
    const base = { target: "trip" as const, id: TRIP_ID };
    expect(
      prepareMediaUploadSchema.safeParse({
        ...base,
        kind: "photo",
        contentType: "image/jpeg",
        byteSize: 5 * 1024 * 1024,
      }).success,
    ).toBe(true);
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "photo",
          contentType: "image/heic",
          byteSize: 10,
        }),
      ),
    ).toBe("invalid_type");
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "photo",
          contentType: "image/jpeg",
          byteSize: 5 * 1024 * 1024 + 1,
        }),
      ),
    ).toBe("too_large");
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "video",
          contentType: "video/mp4",
          byteSize: 25 * 1024 * 1024 + 1,
          posterBytes: 10,
        }),
      ),
    ).toBe("too_large");
    // Spec 0027: a video's poster is signed for its size too, and stays within 1 MB.
    expect(
      prepareMediaUploadSchema.safeParse({
        ...base,
        kind: "video",
        contentType: "video/mp4",
        byteSize: 25 * 1024 * 1024,
        posterBytes: 1024 * 1024,
      }).success,
    ).toBe(true);
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "video",
          contentType: "video/mp4",
          byteSize: 10,
        }),
      ),
    ).toBe("invalid_input");
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "video",
          contentType: "video/mp4",
          byteSize: 10,
          posterBytes: 1024 * 1024 + 1,
        }),
      ),
    ).toBe("too_large");
    expect(
      code(
        prepareMediaUploadSchema.safeParse({
          ...base,
          kind: "video",
          contentType: "video/quicktime",
          byteSize: 10,
        }),
      ),
    ).toBe("invalid_type");
  });

  it("accepts only paths in the trip's own folder", () => {
    expect(isTripMediaPath(TRIP_ID, `trips/${TRIP_ID}/${FILE}.jpg`, "photo")).toBe(true);
    expect(isTripMediaPath(TRIP_ID, `trips/${TRIP_ID}/${FILE}-poster.jpg`, "poster")).toBe(true);
    expect(isTripMediaPath(TRIP_ID, `trips/${TRIP_ID}/${FILE}.mp4`, "photo")).toBe(false);
    expect(isTripMediaPath(TRIP_ID, `trips/other/${FILE}.jpg`, "photo")).toBe(false);
    expect(isTripMediaPath(TRIP_ID, `trips/${TRIP_ID}/../x/${FILE}.jpg`, "photo")).toBe(false);

    const media = { tripId: TRIP_ID, width: 1600, height: 1200 };
    expect(
      code(
        addTripMediaSchema.safeParse({
          ...media,
          kind: "photo",
          path: `trips/c0000000-0000-4000-8000-000000000009/${FILE}.jpg`,
        }),
      ),
    ).toBe("upload_missing");
    expect(
      code(
        addTripMediaSchema.safeParse({
          ...media,
          kind: "video",
          path: `trips/${TRIP_ID}/${FILE}.mp4`,
        }),
      ),
    ).toBe("upload_missing");
    expect(
      addTripMediaSchema.parse({
        ...media,
        kind: "photo",
        path: `trips/${TRIP_ID}/${FILE}.jpg`,
        posterPath: `trips/${TRIP_ID}/${FILE}-poster.jpg`,
      }).posterPath,
    ).toBeNull();
  });

  it("captions are optional and at most 160 characters", () => {
    expect(updateMediaCaptionSchema.parse({ mediaId: TRIP_ID, caption: "  " }).caption).toBeNull();
    expect(
      code(updateMediaCaptionSchema.safeParse({ mediaId: TRIP_ID, caption: "x".repeat(161) })),
    ).toBe("invalid_caption");
  });
});
