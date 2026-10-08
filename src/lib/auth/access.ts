import type { AppLocale } from "@/i18n/routing";

// Pure access rules for staff (spec 0002). The database decides who is active (RLS returns no staff
// row for a disabled user or a user of a disabled agency); these functions only turn that answer into
// redirects for pages and result codes for server actions. Unit tested in access.test.ts.

export type StaffRole = "admin" | "agency";

export type StaffAgency = { id: string; slug: string; name: string; nameAr: string | null };

export type Staff = {
  userId: string;
  role: StaffRole;
  email: string;
  displayName: string;
  phone: string | null;
  mustChangePassword: boolean;
  agency: StaffAgency | null;
};

export type StaffSession =
  { status: "anonymous" } | { status: "inactive" } | { status: "active"; staff: Staff };

export type AccessCode =
  "unauthenticated" | "access_disabled" | "must_change_password" | "forbidden";

export type AccessResult = { ok: true; staff: Staff } | { ok: false; code: AccessCode };

/** Server action gate (AC-8, AC-18): an active staff row, the right role, and no pending password change. */
export function checkAccess(
  session: StaffSession,
  need: { role?: StaffRole; allowMustChangePassword?: boolean } = {},
): AccessResult {
  if (session.status === "anonymous") return { ok: false, code: "unauthenticated" };
  if (session.status === "inactive") return { ok: false, code: "access_disabled" };
  const { staff } = session;
  if (staff.mustChangePassword && !need.allowMustChangePassword) {
    return { ok: false, code: "must_change_password" };
  }
  if (need.role && staff.role !== need.role) return { ok: false, code: "forbidden" };
  return { ok: true, staff };
}

export type StaffPage = "login" | "staff" | "access-disabled" | "account" | "admin" | "portal";

export type PageRedirect = { href: string; locale: AppLocale };

/** Where a role lands after sign in. The admin area is English only (AC-14). */
export function homeFor(role: StaffRole, locale: AppLocale): PageRedirect {
  return role === "admin" ? { href: "/admin", locale: "en" } : { href: "/portal", locale };
}

/**
 * Page gate (AC-1, AC-4, AC-8, AC-14): null to render the page, else where to send the visitor.
 * Admin pages always resolve in English; everything else keeps the visitor's language.
 */
export function staffPageRedirect(
  session: StaffSession,
  page: StaffPage,
  requestedLocale: AppLocale,
): PageRedirect | null {
  const locale: AppLocale = page === "admin" ? "en" : requestedLocale;

  if (page === "login") {
    return session.status === "active" ? { href: "/staff", locale } : null;
  }
  if (session.status === "anonymous") return { href: "/login", locale };
  if (page === "access-disabled") {
    return session.status === "active" ? { href: "/staff", locale } : null;
  }
  if (session.status === "inactive") return { href: "/access-disabled", locale };

  const { staff } = session;
  if (page === "account") return null;
  if (staff.mustChangePassword) return { href: "/account/password", locale };
  if (page === "staff") return homeFor(staff.role, locale);
  if (page === "admin" && staff.role !== "admin") return homeFor(staff.role, locale);
  if (page === "portal" && staff.role !== "agency") return homeFor(staff.role, locale);
  return null;
}

/** Effective access, which the Supabase Auth ban mirrors (AC-9): user active AND (admin OR agency active). */
export function hasEffectiveAccess(row: {
  role: string;
  disabled_at: string | null;
  agency: { disabled_at: string | null } | null;
}): boolean {
  if (row.disabled_at !== null) return false;
  if (row.role === "admin") return true;
  return row.agency !== null && row.agency.disabled_at === null;
}
