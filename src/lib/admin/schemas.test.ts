import { describe, expect, it } from "vitest";
import { firstIssueCode } from "@/lib/auth/schemas";
import {
  AGENCY_TAGLINE_MAX,
  agencyTaglineSchema,
  createAgencySchema,
  createStaffSchema,
  setDisabledSchema,
  slugify,
  updateAgencySchema,
} from "./schemas";

const AGENCY_ID = "a0000000-0000-4000-8000-000000000001";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

describe("slugify", () => {
  it("suggests a slug from a name", () => {
    expect(slugify("Nile Sunset Tours")).toBe("nile-sunset-tours");
    expect(slugify("  Café & Co. -- Luxor ")).toBe("cafe-co-luxor");
    expect(slugify("رحلات النيل")).toBe("");
    expect(slugify("a".repeat(70))).toHaveLength(60);
  });
});

describe("createAgencySchema (AC-5)", () => {
  it("trims and lowercases the slug on the server", () => {
    expect(
      createAgencySchema.parse({ slug: "  Nile-Tours ", name: " Nile Tours ", nameAr: " " }),
    ).toEqual({ slug: "nile-tours", name: "Nile Tours", nameAr: null });
  });

  it("allows only lowercase letters, digits, and single hyphens, up to 60", () => {
    for (const slug of ["nile tours", "nile--tours", "-nile", "nile-", "nile_tours", ""]) {
      expect(code(createAgencySchema.safeParse({ slug, name: "Nile", nameAr: "" }))).toBe(
        "invalid_slug",
      );
    }
    expect(
      code(createAgencySchema.safeParse({ slug: "a".repeat(61), name: "Nile", nameAr: "" })),
    ).toBe("invalid_slug");
    expect(
      createAgencySchema.safeParse({ slug: "a".repeat(60), name: "N", nameAr: "" }).success,
    ).toBe(true);
  });

  it("requires a name of up to 120 characters; the Arabic name is optional", () => {
    expect(code(createAgencySchema.safeParse({ slug: "nile", name: " ", nameAr: "" }))).toBe(
      "invalid_name",
    );
    expect(
      code(createAgencySchema.safeParse({ slug: "nile", name: "x".repeat(121), nameAr: "" })),
    ).toBe("invalid_name");
    expect(
      createAgencySchema.parse({ slug: "nile", name: "Nile", nameAr: "رحلات النيل" }).nameAr,
    ).toBe("رحلات النيل");
  });

  it("rename needs a real id", () => {
    expect(code(updateAgencySchema.safeParse({ id: "nope", name: "Nile", nameAr: "" }))).toBe(
      "not_found",
    );
  });
});

describe("setDisabledSchema (AC-9, AC-10)", () => {
  it("needs a reason and a confirmation to disable", () => {
    expect(code(setDisabledSchema.safeParse({ disabled: "true", reason: "  " }))).toBe(
      "reason_required",
    );
    expect(code(setDisabledSchema.safeParse({ disabled: "true", reason: "Fraud report" }))).toBe(
      "confirm_required",
    );
    expect(
      setDisabledSchema.parse({ disabled: "true", reason: " Fraud report ", confirm: "yes" }),
    ).toEqual({ disabled: true, reason: "Fraud report", confirm: "yes" });
  });

  it("needs nothing to enable", () => {
    expect(setDisabledSchema.parse({ disabled: "false", reason: "" }).disabled).toBe(false);
  });
});

describe("createStaffSchema (AC-6, AC-7)", () => {
  const base = { email: " New.User@Example.COM ", displayName: "New User", phone: "" };

  it("lowercases the email and drops the agency for admins", () => {
    expect(createStaffSchema.parse({ ...base, role: "admin", agencyId: AGENCY_ID })).toEqual({
      role: "admin",
      email: "new.user@example.com",
      displayName: "New User",
      phone: null,
      agencyId: null,
    });
  });

  it("requires an agency for agency logins", () => {
    expect(code(createStaffSchema.safeParse({ ...base, role: "agency", agencyId: "" }))).toBe(
      "agency_required",
    );
    expect(createStaffSchema.parse({ ...base, role: "agency", agencyId: AGENCY_ID }).agencyId).toBe(
      AGENCY_ID,
    );
  });

  it("rejects bad emails and phones", () => {
    expect(
      code(
        createStaffSchema.safeParse({
          ...base,
          email: "not-an-email",
          role: "admin",
          agencyId: "",
        }),
      ),
    ).toBe("invalid_email");
    expect(
      code(createStaffSchema.safeParse({ ...base, phone: "call me", role: "admin", agencyId: "" })),
    ).toBe("invalid_phone");
  });
});

describe("agencyTaglineSchema (spec 0005 AC-13)", () => {
  it("collapses whitespace and line breaks into one line", () => {
    expect(
      agencyTaglineSchema.parse({ id: AGENCY_ID, tagline: "  Nile \n cruise   operator " }),
    ).toEqual({ id: AGENCY_ID, tagline: "Nile cruise operator" });
  });

  it("turns a blank title into null, which clears it", () => {
    expect(agencyTaglineSchema.parse({ id: AGENCY_ID, tagline: " \t\n " }).tagline).toBeNull();
  });

  it("allows exactly 80 characters and refuses 81", () => {
    expect(
      agencyTaglineSchema.safeParse({ id: AGENCY_ID, tagline: "a".repeat(AGENCY_TAGLINE_MAX) })
        .success,
    ).toBe(true);
    expect(
      code(
        agencyTaglineSchema.safeParse({
          id: AGENCY_ID,
          tagline: "a".repeat(AGENCY_TAGLINE_MAX + 1),
        }),
      ),
    ).toBe("tagline_too_long");
  });

  it("refuses an id that is not a uuid", () => {
    expect(code(agencyTaglineSchema.safeParse({ id: "nope", tagline: "x" }))).toBe("not_found");
  });
});
