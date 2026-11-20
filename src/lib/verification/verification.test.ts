import { describe, expect, it } from "vitest";
import { platform } from "@/config/platform";
import {
  checkedCount,
  matchesDocumentType,
  needsUncheckedConfirmation,
  requirementItems,
  verificationStatusTone,
} from "./logic";
import {
  DOCUMENT_EXTENSIONS,
  prepareDocumentSchema,
  saveItemSchema,
  saveVerificationSchema,
  setDocumentSchema,
  VERIFICATION_STATUSES,
} from "./schemas";

// Spec 0006 slice 08b, AC-15 to AC-19: the verification inputs (each issue message is the action's
// result code), the "N of M checked" count over the configured list, the confirmation before an
// approval with unchecked items, and the status pill tones (text always beside the colour).

const AGENCY = "a0000000-0000-4000-8000-000000000901";
const DOC = `${AGENCY}/d0000000-0000-4000-8000-000000000001.pdf`;

function item(requirement: string, checked: boolean) {
  return {
    id: `i-${requirement}`,
    requirement,
    value: null,
    documentPath: null,
    checkedAt: checked ? "2026-11-20T10:00:00Z" : null,
  };
}

describe("verification statuses and config", () => {
  it("has the six statuses of AC-15, in the database's spelling", () => {
    expect(VERIFICATION_STATUSES).toEqual([
      "pending",
      "under_review",
      "approved",
      "more_info_required",
      "rejected",
      "suspended",
    ]);
  });

  it("lists the five brief §8 requirements in the database's name format", () => {
    expect(platform.verificationRequirements).toHaveLength(5);
    for (const name of platform.verificationRequirements) {
      expect(name).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
    }
  });

  it("gives every status a tone, never colour alone (the pill carries the text)", () => {
    expect(verificationStatusTone("approved")).toBe("success");
    expect(verificationStatusTone("suspended")).toBe("danger");
    expect(verificationStatusTone("rejected")).toBe("danger");
    expect(verificationStatusTone("more_info_required")).toBe("warning");
    expect(verificationStatusTone("pending")).toBe("neutral");
    expect(verificationStatusTone("under_review")).toBe("neutral");
  });
});

describe("saveVerificationSchema (AC-15, AC-16)", () => {
  const base = { agencyId: AGENCY, status: "approved", notes: "", confirmUnchecked: "" };

  it("trims notes, keeps line breaks, and stores blank notes as none", () => {
    expect(saveVerificationSchema.parse({ ...base, notes: "  seen\r\nat the office " })).toEqual({
      agencyId: AGENCY,
      status: "approved",
      notes: "seen\nat the office",
      confirmUnchecked: false,
    });
    expect(saveVerificationSchema.parse(base).notes).toBeNull();
  });

  it("refuses an unknown status, long notes, and a bad agency id with their codes", () => {
    const issue = (input: object) =>
      saveVerificationSchema.safeParse({ ...base, ...input }).error?.issues[0]?.message;
    expect(issue({ status: "verified" })).toBe("invalid_input");
    expect(issue({ notes: "n".repeat(2001) })).toBe("invalid_notes");
    expect(issue({ agencyId: "nope" })).toBe("not_found");
  });

  it("reads the confirmation tick", () => {
    expect(saveVerificationSchema.parse({ ...base, confirmUnchecked: "on" }).confirmUnchecked).toBe(
      true,
    );
  });
});

describe("saveItemSchema (AC-15)", () => {
  const base = { agencyId: AGENCY, requirement: "tourism_license", value: "", checked: "" };

  it("takes a configured requirement, a trimmed value (blank is none), and the mark", () => {
    expect(saveItemSchema.parse({ ...base, value: "  TL 123 ", checked: "on" })).toEqual({
      agencyId: AGENCY,
      requirement: "tourism_license",
      value: "TL 123",
      checked: true,
    });
    expect(saveItemSchema.parse(base)).toMatchObject({ value: null, checked: false });
  });

  it("refuses a requirement that is not configured, and a value over 300", () => {
    const issue = (input: object) =>
      saveItemSchema.safeParse({ ...base, ...input }).error?.issues[0]?.message;
    expect(issue({ requirement: "bank_statement" })).toBe("unknown_requirement");
    expect(issue({ value: "v".repeat(301) })).toBe("invalid_value");
  });
});

describe("document inputs (AC-17)", () => {
  it("accepts PDF and images up to 10 MiB and names the extension", () => {
    const parsed = prepareDocumentSchema.parse({
      agencyId: AGENCY,
      requirement: "company_identity",
      contentType: "application/pdf",
      byteSize: 10 * 1024 * 1024,
    });
    expect(DOCUMENT_EXTENSIONS[parsed.contentType]).toBe("pdf");
    expect(DOCUMENT_EXTENSIONS["image/jpeg"]).toBe("jpg");
  });

  it("refuses other types, empty files, and files over the limit", () => {
    const issue = (input: object) =>
      prepareDocumentSchema.safeParse({
        agencyId: AGENCY,
        requirement: "company_identity",
        contentType: "application/pdf",
        byteSize: 1000,
        ...input,
      }).error?.issues[0]?.message;
    expect(issue({ contentType: "image/gif" })).toBe("invalid_type");
    expect(issue({ byteSize: 0 })).toBe("too_large");
    expect(issue({ byteSize: platform.verificationDocumentMaxBytes + 1 })).toBe("too_large");
  });

  it("takes only a path in the agency's own folder", () => {
    const parse = (path: string | null) =>
      setDocumentSchema.safeParse({ agencyId: AGENCY, requirement: "office_contact", path });
    expect(parse(DOC).success).toBe(true);
    expect(parse(null).success).toBe(false);
    expect(
      parse(`a0000000-0000-4000-8000-000000000902/d0000000-0000-4000-8000-000000000001.pdf`).error
        ?.issues[0]?.message,
    ).toBe("upload_missing");
    expect(parse(`${AGENCY}/../x.pdf`).success).toBe(false);
  });
});

describe("checked count and the approval confirmation (AC-15)", () => {
  it("counts checked items of configured requirements only", () => {
    const items = [
      item("tourism_license", true),
      item("company_identity", true),
      item("office_contact", false),
      item("retired_requirement", true),
    ];
    expect(checkedCount(items)).toBe(2);
  });

  it("lists every configured requirement in order, with its item or an empty one", () => {
    const rows = requirementItems([item("office_contact", true)]);
    expect(rows.map((row) => row.requirement)).toEqual([...platform.verificationRequirements]);
    expect(
      rows.find((row) => row.requirement === "office_contact")?.item?.checkedAt,
    ).not.toBeNull();
    expect(rows.find((row) => row.requirement === "tourism_license")?.item).toBeNull();
  });

  it("asks only when moving into Approved with an unchecked item", () => {
    expect(needsUncheckedConfirmation({ from: "under_review", to: "approved", checked: 4 })).toBe(
      true,
    );
    expect(needsUncheckedConfirmation({ from: "under_review", to: "approved", checked: 5 })).toBe(
      false,
    );
    expect(needsUncheckedConfirmation({ from: "approved", to: "approved", checked: 0 })).toBe(
      false,
    );
    expect(needsUncheckedConfirmation({ from: "pending", to: "rejected", checked: 0 })).toBe(false);
  });
});

describe("matchesDocumentType (AC-17, security review 08b)", () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  it("accepts each type by its signature", () => {
    expect(matchesDocumentType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31), "pdf")).toBe(true);
    expect(matchesDocumentType(bytes(0xff, 0xd8, 0xff, 0xe0), "jpg")).toBe(true);
    expect(matchesDocumentType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "png")).toBe(
      true,
    );
    expect(
      matchesDocumentType(
        bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50),
        "webp",
      ),
    ).toBe(true);
  });

  it("refuses other bytes, a type under another name, and unknown extensions", () => {
    expect(matchesDocumentType(bytes(0x3c, 0x68, 0x74, 0x6d, 0x6c), "pdf")).toBe(false);
    expect(matchesDocumentType(bytes(0xff, 0xd8, 0xff, 0xe0), "png")).toBe(false);
    expect(
      matchesDocumentType(
        bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20),
        "webp",
      ),
    ).toBe(false);
    expect(matchesDocumentType(bytes(0x25, 0x50, 0x44, 0x46, 0x2d), "exe")).toBe(false);
    expect(matchesDocumentType(bytes(), "pdf")).toBe(false);
  });
});
