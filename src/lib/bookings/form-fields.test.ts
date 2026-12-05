import { describe, expect, it } from "vitest";
import { errorKeyForField } from "./form-fields";

describe("errorKeyForField (spec 0013 AC-18)", () => {
  it("maps contact fields to their own error keys", () => {
    expect(errorKeyForField("email")).toBe("email");
    expect(errorKeyForField("phone")).toBe("phone");
    expect(errorKeyForField("nationality")).toBe("nationality");
  });

  it("maps each traveler name input to its schema path", () => {
    expect(errorKeyForField("traveler-0")).toBe("travelers.0.fullName");
    expect(errorKeyForField("traveler-7")).toBe("travelers.7.fullName");
  });

  it("ignores anything else", () => {
    expect(errorKeyForField("cf-turnstile-response")).toBeNull();
    expect(errorKeyForField("traveler-x")).toBeNull();
  });
});
