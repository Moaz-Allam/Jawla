import { describe, expect, it } from "vitest";
import { firstIssueCode } from "@/lib/auth/schemas";
import {
  CONTENT_IMAGE_MAX_BYTES,
  createDestinationSchema,
  isDestinationImagePath,
  isHeroImagePath,
  prepareContentImageSchema,
  renameDestinationSchema,
  setDestinationImageCreditSchema,
  setDestinationImageSchema,
  setHeroImageSchema,
} from "./schemas";

// Spec 0005 AC-13: the same path rules the database guards enforce, checked before an upload or a
// save, so a crafted call never reaches bucket folders it does not own.

const DESTINATION = "d0000000-0000-4000-8000-000000000001";
const OTHER = "d0000000-0000-4000-8000-000000000002";
const FILE = "e0000000-0000-4000-8000-000000000001";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

describe("isDestinationImagePath", () => {
  it("accepts only a JPEG named by a uuid inside the destination's own folder", () => {
    expect(isDestinationImagePath(DESTINATION, `destinations/${DESTINATION}/${FILE}.jpg`)).toBe(
      true,
    );
    for (const path of [
      `destinations/${OTHER}/${FILE}.jpg`,
      `destinations/${DESTINATION}/${FILE}.png`,
      `destinations/${DESTINATION}/${FILE}.jpeg`,
      `destinations/${DESTINATION}/photo.jpg`,
      `destinations/${DESTINATION}/nested/${FILE}.jpg`,
      `trips/${DESTINATION}/${FILE}.jpg`,
      `../destinations/${DESTINATION}/${FILE}.jpg`,
      ` destinations/${DESTINATION}/${FILE}.jpg`,
      "",
    ]) {
      expect(isDestinationImagePath(DESTINATION, path), path).toBe(false);
    }
  });
});

describe("isHeroImagePath", () => {
  it("accepts only site/hero-<uuid>.jpg", () => {
    expect(isHeroImagePath(`site/hero-${FILE}.jpg`)).toBe(true);
    for (const path of [
      `site/hero-${FILE}.png`,
      `site/${FILE}.jpg`,
      `site/hero-${FILE}.jpg/extra`,
      `site/nested/hero-${FILE}.jpg`,
      `destinations/${DESTINATION}/${FILE}.jpg`,
      "site/hero-1.jpg",
      "",
    ]) {
      expect(isHeroImagePath(path), path).toBe(false);
    }
  });
});

describe("prepareContentImageSchema", () => {
  const hero = { target: "hero", contentType: "image/jpeg", byteSize: 1000 };

  it("accepts a JPEG within the size limit for the hero or a destination", () => {
    expect(prepareContentImageSchema.safeParse(hero).success).toBe(true);
    expect(
      prepareContentImageSchema.safeParse({ ...hero, target: "destination", id: DESTINATION })
        .success,
    ).toBe(true);
    expect(
      prepareContentImageSchema.safeParse({ ...hero, byteSize: CONTENT_IMAGE_MAX_BYTES }).success,
    ).toBe(true);
  });

  it("refuses other types, empty or oversized files, and a destination without an id", () => {
    expect(code(prepareContentImageSchema.safeParse({ ...hero, contentType: "image/png" }))).toBe(
      "invalid_type",
    );
    expect(
      code(prepareContentImageSchema.safeParse({ ...hero, byteSize: CONTENT_IMAGE_MAX_BYTES + 1 })),
    ).toBe("too_large");
    expect(code(prepareContentImageSchema.safeParse({ ...hero, byteSize: 0 }))).toBe("too_large");
    expect(code(prepareContentImageSchema.safeParse({ ...hero, target: "destination" }))).toBe(
      "not_found",
    );
    expect(code(prepareContentImageSchema.safeParse({ ...hero, target: "banner" }))).toBe(
      "invalid_input",
    );
  });
});

describe("destination and hero save schemas", () => {
  it("accepts a path in the right folder or null to remove the image", () => {
    const own = `destinations/${DESTINATION}/${FILE}.jpg`;
    expect(setDestinationImageSchema.safeParse({ id: DESTINATION, path: own }).success).toBe(true);
    expect(setDestinationImageSchema.safeParse({ id: DESTINATION, path: null }).success).toBe(true);
    expect(setHeroImageSchema.safeParse({ path: `site/hero-${FILE}.jpg` }).success).toBe(true);
    expect(setHeroImageSchema.safeParse({ path: null }).success).toBe(true);
  });

  it("refuses another destination's folder, the other target's folder, and missing paths", () => {
    const foreign = `destinations/${OTHER}/${FILE}.jpg`;
    expect(code(setDestinationImageSchema.safeParse({ id: DESTINATION, path: foreign }))).toBe(
      "upload_missing",
    );
    expect(
      code(setDestinationImageSchema.safeParse({ id: DESTINATION, path: `site/hero-${FILE}.jpg` })),
    ).toBe("upload_missing");
    expect(code(setHeroImageSchema.safeParse({ path: foreign }))).toBe("upload_missing");
    expect(code(setHeroImageSchema.safeParse({}))).toBe("upload_missing");
    expect(code(setDestinationImageSchema.safeParse({ id: "nope", path: null }))).toBe("not_found");
  });
});

describe("destination names", () => {
  it("trims, and refuses blank or longer than 80 characters", () => {
    expect(
      createDestinationSchema.parse({ name: "  Marsa Alam ", nameAr: "", slug: "marsa-alam" }),
    ).toEqual({ name: "Marsa Alam", nameAr: null, slug: "marsa-alam" });
    expect(
      code(renameDestinationSchema.safeParse({ id: DESTINATION, name: "   ", nameAr: "" })),
    ).toBe("invalid_name");
    expect(
      code(
        renameDestinationSchema.safeParse({ id: DESTINATION, name: "x".repeat(81), nameAr: "" }),
      ),
    ).toBe("invalid_name");
    expect(
      renameDestinationSchema.safeParse({ id: DESTINATION, name: "x".repeat(80), nameAr: "" })
        .success,
    ).toBe(true);
  });

  it("takes an optional Arabic name: trimmed, blank clears it, at most 80 characters (spec 0018)", () => {
    expect(
      renameDestinationSchema.parse({ id: DESTINATION, name: "Siwa", nameAr: "  واحة سيوة " }),
    ).toEqual({ id: DESTINATION, name: "Siwa", nameAr: "واحة سيوة" });
    expect(
      renameDestinationSchema.parse({ id: DESTINATION, name: "Siwa", nameAr: "   " }).nameAr,
    ).toBeNull();
    expect(
      code(
        createDestinationSchema.safeParse({ name: "Siwa", nameAr: "ع".repeat(81), slug: "siwa" }),
      ),
    ).toBe("invalid_name_ar");
    expect(
      createDestinationSchema.safeParse({ name: "Siwa", nameAr: "ع".repeat(80), slug: "siwa" })
        .success,
    ).toBe(true);
    for (const nameAr of ["\u200f", "\u202eسيوة", "42"]) {
      expect(code(createDestinationSchema.safeParse({ name: "Siwa", nameAr, slug: "siwa" }))).toBe(
        "invalid_name_ar",
      );
    }
  });
});

describe("setDestinationImageCreditSchema (spec 0026)", () => {
  const parse = (credit: string, creditUrl = "") =>
    setDestinationImageCreditSchema.safeParse({ id: DESTINATION, credit, creditUrl });

  it("keeps a credit and an https source link, trimmed", () => {
    const result = parse(
      "  Jane Doe, CC BY-SA 4.0 ",
      " https://commons.wikimedia.org/wiki/File:A.jpg ",
    );
    expect(result.success && result.data).toEqual({
      id: DESTINATION,
      credit: "Jane Doe, CC BY-SA 4.0",
      creditUrl: "https://commons.wikimedia.org/wiki/File:A.jpg",
    });
  });

  it("clears both with blanks, and allows a credit without a link", () => {
    expect(parse("", "").success && parse("", "").data).toMatchObject({
      credit: null,
      creditUrl: null,
    });
    expect(parse("Own photo").success).toBe(true);
  });

  it("refuses a long or multi line credit, and a link without a credit", () => {
    expect(code(parse("a".repeat(161)))).toBe("invalid_image_credit");
    expect(code(parse("Jane\nDoe"))).toBe("invalid_image_credit");
    expect(code(parse("", "https://example.com/a"))).toBe("invalid_image_credit");
  });

  it("takes only https links with no spaces or markup", () => {
    for (const url of [
      "http://example.com/a",
      "javascript:alert(1)",
      "https://example.com/a b",
      'https://example.com/"onmouseover',
      `https://example.com/${"a".repeat(500)}`,
    ]) {
      expect(code(parse("Jane", url))).toBe("invalid_image_credit_url");
    }
  });
});
