import { describe, expect, it } from "vitest";
import { isStaffPath } from "./paths";

describe("isStaffPath (AC-16)", () => {
  it("matches every staff page in both languages", () => {
    for (const path of [
      "/login",
      "/ar/login",
      "/staff",
      "/admin",
      "/admin/staff",
      "/ar/admin/audit",
      "/portal",
      "/ar/portal",
      "/account/password",
      "/ar/account/password",
      "/access-disabled",
    ]) {
      expect(isStaffPath(path), path).toBe(true);
    }
  });

  it("leaves public pages alone", () => {
    for (const path of [
      "/",
      "/ar",
      "/trips/nile-cruise",
      "/ar/trips/x",
      "/administer",
      "/login-help",
      "/portals",
    ]) {
      expect(isStaffPath(path), path).toBe(false);
    }
  });
});
