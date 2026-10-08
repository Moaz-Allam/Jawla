import { describe, expect, it } from "vitest";
import { firstIssueCode, passwordChangeSchema, profileSchema } from "./schemas";

function code(result: { success: boolean; error?: Parameters<typeof firstIssueCode>[0] }) {
  return result.success ? null : firstIssueCode(result.error!);
}

describe("profileSchema", () => {
  it("trims the name and turns an empty phone into null", () => {
    expect(profileSchema.parse({ displayName: "  Mona  ", phone: "   " })).toEqual({
      displayName: "Mona",
      phone: null,
    });
  });

  it("accepts phones with digits, spaces, and a leading +, 8 to 20 characters", () => {
    expect(profileSchema.parse({ displayName: "Mona", phone: "+20 100 123 4567" }).phone).toBe(
      "+20 100 123 4567",
    );
    expect(code(profileSchema.safeParse({ displayName: "Mona", phone: "0100-123-4567" }))).toBe(
      "invalid_phone",
    );
    expect(code(profileSchema.safeParse({ displayName: "Mona", phone: "1234567" }))).toBe(
      "invalid_phone",
    );
    expect(code(profileSchema.safeParse({ displayName: "Mona", phone: "1".repeat(21) }))).toBe(
      "invalid_phone",
    );
  });

  it("requires a name of up to 80 characters", () => {
    expect(code(profileSchema.safeParse({ displayName: "  ", phone: "" }))).toBe(
      "invalid_display_name",
    );
    expect(code(profileSchema.safeParse({ displayName: "x".repeat(81), phone: "" }))).toBe(
      "invalid_display_name",
    );
  });
});

describe("passwordChangeSchema (AC-8)", () => {
  it("requires the new password to be 12 to 72 characters", () => {
    expect(
      code(passwordChangeSchema.safeParse({ currentPassword: "x", newPassword: "short" })),
    ).toBe("weak_password");
    expect(
      code(passwordChangeSchema.safeParse({ currentPassword: "x", newPassword: "y".repeat(73) })),
    ).toBe("weak_password");
    expect(
      passwordChangeSchema.safeParse({ currentPassword: "x", newPassword: "y".repeat(12) }).success,
    ).toBe(true);
  });

  it("requires the current password", () => {
    expect(
      code(passwordChangeSchema.safeParse({ currentPassword: "", newPassword: "y".repeat(12) })),
    ).toBe("wrong_current_password");
  });
});
