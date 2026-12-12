import { describe, expect, it } from "vitest";
import {
  checkAccess,
  hasEffectiveAccess,
  type Staff,
  type StaffSession,
  staffPageRedirect,
} from "./access";

const admin: Staff = {
  userId: "a1",
  role: "admin",
  email: "admin@test.local",
  displayName: "Admin",
  phone: null,
  mustChangePassword: false,
  agency: null,
  aal: "aal2",
  hasVerifiedFactor: true,
};
const agencyUser: Staff = {
  ...admin,
  userId: "b1",
  role: "agency",
  agency: { id: "g1", slug: "agency-one", name: "Agency One", nameAr: null },
  aal: "aal1",
  hasVerifiedFactor: false,
};
// Spec 0011: password only admin sessions, with and without a verified authenticator.
const adminCode: Staff = { ...admin, aal: "aal1" };
const adminSetup: Staff = { ...admin, aal: "aal1", hasVerifiedFactor: false };

const anonymous: StaffSession = { status: "anonymous" };
const inactive: StaffSession = { status: "inactive" };
const active = (staff: Staff): StaffSession => ({ status: "active", staff });
const mustChange = (staff: Staff): StaffSession => active({ ...staff, mustChangePassword: true });

describe("checkAccess (server actions, AC-8, AC-18)", () => {
  it("refuses anonymous and inactive callers", () => {
    expect(checkAccess(anonymous)).toEqual({ ok: false, code: "unauthenticated" });
    expect(checkAccess(inactive)).toEqual({ ok: false, code: "access_disabled" });
  });

  it("refuses every action while the password mark is set, except the password change", () => {
    expect(checkAccess(mustChange(admin), { role: "admin" })).toEqual({
      ok: false,
      code: "must_change_password",
    });
    expect(checkAccess(mustChange(admin), { allowMustChangePassword: true }).ok).toBe(true);
  });

  it("checks the role", () => {
    expect(checkAccess(active(agencyUser), { role: "admin" })).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(checkAccess(active(admin), { role: "admin" })).toEqual({ ok: true, staff: admin });
    expect(checkAccess(active(agencyUser))).toEqual({ ok: true, staff: agencyUser });
  });
});

describe("staffPageRedirect (pages, AC-1, AC-4, AC-8, AC-14)", () => {
  it("sends anonymous visitors to the login page in the matching language", () => {
    expect(staffPageRedirect(anonymous, "portal", "ar")).toEqual({ href: "/login", locale: "ar" });
    expect(staffPageRedirect(anonymous, "portal", "en")).toEqual({ href: "/login", locale: "en" });
    expect(staffPageRedirect(anonymous, "admin", "ar")).toEqual({ href: "/login", locale: "en" });
    expect(staffPageRedirect(anonymous, "account", "ar")).toEqual({ href: "/login", locale: "ar" });
    expect(staffPageRedirect(anonymous, "access-disabled", "ar")).toEqual({
      href: "/login",
      locale: "ar",
    });
  });

  it("shows the login page unless the visitor is already an active staff member", () => {
    expect(staffPageRedirect(anonymous, "login", "ar")).toBeNull();
    expect(staffPageRedirect(inactive, "login", "en")).toBeNull();
    expect(staffPageRedirect(active(admin), "login", "ar")).toEqual({
      href: "/staff",
      locale: "ar",
    });
  });

  it("sends signed in users without an active staff row to access disabled", () => {
    for (const page of ["staff", "account", "admin", "portal"] as const) {
      expect(staffPageRedirect(inactive, page, "ar")?.href).toBe("/access-disabled");
    }
    expect(staffPageRedirect(inactive, "access-disabled", "ar")).toBeNull();
    expect(staffPageRedirect(active(agencyUser), "access-disabled", "ar")).toEqual({
      href: "/staff",
      locale: "ar",
    });
  });

  it("forces the password page before any other staff page", () => {
    expect(staffPageRedirect(mustChange(agencyUser), "portal", "ar")).toEqual({
      href: "/account/password",
      locale: "ar",
    });
    expect(staffPageRedirect(mustChange(admin), "admin", "en")).toEqual({
      href: "/account/password",
      locale: "en",
    });
    expect(staffPageRedirect(mustChange(agencyUser), "staff", "en")?.href).toBe(
      "/account/password",
    );
    expect(staffPageRedirect(mustChange(agencyUser), "account", "ar")).toBeNull();
  });

  it("routes each role to its own home, admin in English, portal in the visitor's language", () => {
    expect(staffPageRedirect(active(admin), "staff", "ar")).toEqual({
      href: "/admin",
      locale: "en",
    });
    expect(staffPageRedirect(active(agencyUser), "staff", "ar")).toEqual({
      href: "/portal",
      locale: "ar",
    });
  });

  it("redirects a user opening the other role's area to their own home", () => {
    expect(staffPageRedirect(active(agencyUser), "admin", "en")).toEqual({
      href: "/portal",
      locale: "en",
    });
    expect(staffPageRedirect(active(admin), "portal", "ar")).toEqual({
      href: "/admin",
      locale: "en",
    });
    expect(staffPageRedirect(active(admin), "admin", "en")).toBeNull();
    expect(staffPageRedirect(active(agencyUser), "portal", "ar")).toBeNull();
  });
});

describe("two step login (spec 0011 AC-2, AC-9)", () => {
  const pages = ["staff", "account", "admin", "portal", "two-step"] as const;

  it("checkAccess refuses an aal1 admin before any work, agency logins are unchanged", () => {
    for (const staff of [adminCode, adminSetup]) {
      expect(checkAccess(active(staff), { role: "admin" })).toEqual({
        ok: false,
        code: "two_step_required",
      });
      expect(checkAccess(active(staff))).toEqual({ ok: false, code: "two_step_required" });
    }
    expect(checkAccess(active(agencyUser), { role: "agency" }).ok).toBe(true);
  });

  it("own password and profile work at aal1 only while there is no authenticator", () => {
    const need = { allowMustChangePassword: true, allowBeforeTwoStepSetup: true };
    expect(checkAccess(active(adminSetup), need).ok).toBe(true);
    expect(checkAccess(mustChange(adminSetup), need).ok).toBe(true);
    expect(checkAccess(active(adminCode), need)).toEqual({
      ok: false,
      code: "two_step_required",
    });
    expect(checkAccess(mustChange(adminCode), need)).toEqual({
      ok: false,
      code: "two_step_required",
    });
  });

  it("sends an aal1 admin to the two step page from every staff page but the password page", () => {
    for (const page of ["staff", "admin", "portal"] as const) {
      expect(staffPageRedirect(active(adminCode), page, "ar")).toEqual({
        href: "/account/two-step",
        locale: "en",
      });
      expect(staffPageRedirect(active(adminSetup), page, "ar")).toEqual({
        href: "/account/two-step",
        locale: "en",
      });
    }
    expect(staffPageRedirect(active(adminSetup), "account", "en")).toBeNull();
    expect(staffPageRedirect(active(adminSetup), "two-step", "ar")).toBeNull();
    expect(staffPageRedirect(active(adminCode), "two-step", "ar")).toBeNull();
  });

  it("asks for the password change before setup, but the code before the password change", () => {
    expect(staffPageRedirect(mustChange(adminSetup), "admin", "en")).toEqual({
      href: "/account/password",
      locale: "en",
    });
    expect(staffPageRedirect(mustChange(adminSetup), "two-step", "en")).toEqual({
      href: "/account/password",
      locale: "en",
    });
    expect(staffPageRedirect(mustChange(adminSetup), "account", "en")).toBeNull();
    expect(staffPageRedirect(mustChange(adminCode), "account", "en")).toEqual({
      href: "/account/two-step",
      locale: "en",
    });
    expect(staffPageRedirect(mustChange(adminCode), "two-step", "en")).toBeNull();
    expect(staffPageRedirect(active(adminCode), "account", "en")).toEqual({
      href: "/account/two-step",
      locale: "en",
    });
  });

  it("the two step page sends aal2 admins to /admin and agency logins past the code to their portal", () => {
    expect(staffPageRedirect(active(admin), "two-step", "en")).toEqual({
      href: "/admin",
      locale: "en",
    });
    const agencyWithCode: Staff = { ...agencyUser, aal: "aal2", hasVerifiedFactor: true };
    expect(staffPageRedirect(active(agencyWithCode), "two-step", "ar")).toEqual({
      href: "/portal",
      locale: "ar",
    });
    // Spec 0023 AC-7: an agency sets up two step sign in by choice, or enters its code, in its
    // own language.
    expect(staffPageRedirect(active(agencyUser), "two-step", "ar")).toBeNull();
    const agencyCode: Staff = { ...agencyUser, aal: "aal1", hasVerifiedFactor: true };
    expect(staffPageRedirect(active(agencyCode), "two-step", "ar")).toBeNull();
    expect(staffPageRedirect(active(agencyCode), "portal", "ar")).toEqual({
      href: "/account/two-step",
      locale: "ar",
    });
    // Anyone signed out goes to sign in, in the page's language (agencies use it in Arabic too).
    expect(staffPageRedirect(anonymous, "two-step", "ar")).toEqual({
      href: "/login",
      locale: "ar",
    });
    expect(staffPageRedirect(inactive, "two-step", "en")?.href).toBe("/access-disabled");
  });

  it("an aal2 admin and agency logins never see the two step page elsewhere", () => {
    for (const page of pages.filter((p) => p !== "two-step")) {
      expect(staffPageRedirect(active(admin), page, "en")?.href).not.toBe("/account/two-step");
      expect(staffPageRedirect(active(agencyUser), page, "ar")?.href).not.toBe("/account/two-step");
    }
  });
});

describe("hasEffectiveAccess (the auth ban mirrors it, AC-9)", () => {
  it("is active only when the user is active and, for agency users, the agency is too", () => {
    expect(hasEffectiveAccess({ role: "admin", disabled_at: null, agency: null })).toBe(true);
    expect(hasEffectiveAccess({ role: "admin", disabled_at: "2026-10-07", agency: null })).toBe(
      false,
    );
    expect(
      hasEffectiveAccess({ role: "agency", disabled_at: null, agency: { disabled_at: null } }),
    ).toBe(true);
    expect(
      hasEffectiveAccess({
        role: "agency",
        disabled_at: null,
        agency: { disabled_at: "2026-10-07" },
      }),
    ).toBe(false);
    expect(
      hasEffectiveAccess({
        role: "agency",
        disabled_at: "2026-10-07",
        agency: { disabled_at: null },
      }),
    ).toBe(false);
    expect(hasEffectiveAccess({ role: "agency", disabled_at: null, agency: null })).toBe(false);
  });
});

describe("tourist sessions (spec 0012 AC-10)", () => {
  const tourist: StaffSession = { status: "tourist" };

  it("are no staff login for any server action", () => {
    expect(checkAccess(tourist)).toEqual({ ok: false, code: "unauthenticated" });
    expect(checkAccess(tourist, { allowMustChangePassword: true })).toEqual({
      ok: false,
      code: "unauthenticated",
    });
  });

  it("go to My bookings from every staff page but the login page", () => {
    for (const page of ["staff", "access-disabled", "account", "portal"] as const) {
      expect(staffPageRedirect(tourist, page, "ar")).toEqual({ href: "/bookings", locale: "ar" });
    }
    for (const page of ["admin", "two-step"] as const) {
      expect(staffPageRedirect(tourist, page, "en")).toEqual({ href: "/bookings", locale: "en" });
    }
    expect(staffPageRedirect(tourist, "login", "ar")).toBeNull();
  });
});
