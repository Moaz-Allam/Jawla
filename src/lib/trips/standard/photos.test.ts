import { describe, expect, it } from "vitest";
import type { Answers } from "./answers";
import { photoSubject, subjectPart } from "./photos";

// Spec 0031: what each photo stands for. The database works it out too (`private.trip_photo_subject`);
// supabase/tests/database/196_standard_trips_review_fixes.test.sql asks it the same questions about the
// same answers (`pg_temp.answers()`), so the form and the database never disagree about a photo.

// An offer (it has a date) still says which place it is mainly about (spec 0035).
const EXAMPLE: Answers = {
  destination: "dahab",
  date: "2027-01-10",
  length: "day",
  stops: [
    { place: "three_pools", doing: [{ id: "swim", cost: "included" }] },
    {
      place: "blue_hole",
      main: true,
      doing: [
        { id: "swim", cost: "included" },
        { id: "snorkel", cost: "included" },
        { id: "photo_stop", cost: "included" },
      ],
    },
  ],
  vehicle: "minibus",
  meals: [{ id: "lunch", cost: "included" }],
};

describe("what a photo stands for", () => {
  it("is the main place for the cover and the place photo", () => {
    expect(photoSubject(EXAMPLE, "cover")).toEqual(["place:blue_hole"]);
    expect(photoSubject(EXAMPLE, "place")).toEqual(["place:blue_hole"]);
    const noMain = {
      ...EXAMPLE,
      stops: EXAMPLE.stops!.map((stop) => ({ ...stop, main: undefined })),
    };
    expect(photoSubject(noMain, "cover")).toEqual(["place:three_pools"]);
  });

  it("is a public trip's first place, even where an older draft marks another (spec 0035)", () => {
    const publicTrip = { ...EXAMPLE };
    delete publicTrip.date;
    expect(photoSubject(publicTrip, "cover")).toEqual(["place:three_pools"]);
    expect(photoSubject(publicTrip, "second_place")).toEqual(["place:blue_hole"]);
  });

  it("is what people do there for the activity photo, not standing still", () => {
    expect(photoSubject(EXAMPLE, "activity")).toEqual(["place:blue_hole", "do:swim", "do:snorkel"]);
  });

  it("is the other stops, the vehicle, the room, and the food, where the trip has them", () => {
    expect(photoSubject(EXAMPLE, "second_place")).toEqual(["place:three_pools"]);
    expect(photoSubject(EXAMPLE, "vehicle")).toEqual(["vehicle:minibus"]);
    expect(photoSubject({ ...EXAMPLE, vehicle: "none" }, "vehicle")).toEqual([]);
    expect(
      photoSubject({ ...EXAMPLE, length: "overnight", nights: 1, stay: "hotel3" }, "room"),
    ).toEqual(["stay:hotel3"]);
    expect(photoSubject(EXAMPLE, "room")).toEqual([]);
    expect(photoSubject({ ...EXAMPLE, meals: [] }, "food")).toEqual([]);
    expect(photoSubject(EXAMPLE, "food")).toEqual(["destination:dahab"]);
  });

  it("is the agency's own words for a place, a stay and activities it named (spec 0035)", () => {
    const typed: Answers = {
      destination: "aswan",
      length: "overnight",
      nights: 1,
      stay: "other",
      stayOther: "Nubian house",
      stops: [
        {
          place: "other",
          placeName: "Philae Temple",
          doing: [],
          typed: [{ text: "Felucca ride", cost: "included" }],
        },
        { place: "other", placeName: "Kalabsha Temple", doing: [] },
      ],
    };
    expect(photoSubject(typed, "cover")).toEqual(["place:other:philae temple"]);
    expect(photoSubject(typed, "activity")).toEqual([
      "place:other:philae temple",
      "typed:felucca ride",
    ]);
    expect(photoSubject(typed, "second_place")).toEqual(["place:other:kalabsha temple"]);
    expect(photoSubject(typed, "room")).toEqual(["stay:other:nubian house"]);
  });

  it("is the destination for a video, and nothing before there is a plan", () => {
    expect(photoSubject(EXAMPLE, null)).toEqual(["destination:dahab"]);
    expect(photoSubject({}, "cover")).toEqual([]);
  });
});

describe("subjectPart (spec 0035)", () => {
  it("takes list codes and the words an agency typed, as the admin page sends them", () => {
    for (const part of [
      "place:blue_hole",
      "do:snorkel",
      "typed:entry ticket",
      "typed:the protected area's fee",
      "place:other:wadi el gemal",
      "stay:other:نزل الواحة",
    ]) {
      expect(subjectPart.safeParse(part).success).toBe(true);
    }
    for (const part of ["typed:", "place:Blue", "note:x", "typed:a\u0000b"]) {
      expect(subjectPart.safeParse(part).success).toBe(false);
    }
  });
});
