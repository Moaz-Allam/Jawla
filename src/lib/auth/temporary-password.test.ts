import { describe, expect, it } from "vitest";
import { generateTemporaryPassword, TEMPORARY_PASSWORD_LENGTH } from "./temporary-password";

describe("generateTemporaryPassword", () => {
  const samples = Array.from({ length: 500 }, () => generateTemporaryPassword());

  it("is 16 characters long", () => {
    expect(TEMPORARY_PASSWORD_LENGTH).toBe(16);
    for (const password of samples) expect(password).toHaveLength(16);
  });

  it("never uses look alike characters", () => {
    for (const password of samples) expect(password).not.toMatch(/[0O1lI]/);
  });

  it("always has a lowercase letter, an uppercase letter, and a digit", () => {
    for (const password of samples) {
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/^[a-zA-Z2-9]+$/);
    }
  });

  it("does not repeat", () => {
    expect(new Set(samples).size).toBe(samples.length);
  });
});
