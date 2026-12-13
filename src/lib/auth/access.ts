import type { AppLocale } from "@/i18n/routing";

// Pure access rules for staff (spec 0002). The database decides who is active (RLS returns no staff
// row for a disabled user or a user of a disabled agency); these functions only turn that answer into
// redirects for pages and result codes for server actions. Unit tested in access.test.ts.

export type StaffRole = "admin" | "agency";

export type StaffAgency = { id: string; slug: string; name: string; nameAr: string | null };

/** Supabase Auth assurance level: `aal1` after the password, `aal2` after an authenticator code. */
export type AssuranceLevel = "aal1" | "aal2";

export type Staff = {
  userId: string;
  role: StaffRole;
  email: string;
  displayName: string;
  phone: string | null;
  mustChangePassword: boolean;
  agency: StaffAgency | null;
  /** Spec 0011 AC-2: from the signed access token's `aal` claim; missing counts as `aal1`. */
  aal: AssuranceLevel;
  /** Spec 0011 AC-2, spec 0023 AC-7: a verified authenticator exists (any staff login). */
  hasVerifiedFactor: boolean;
};

/**
 * `tourist` (spec 0012 AC-10): a signed in tourist (the signed `app_metadata.account` mark). Never a
 * staff session: staff pages send it to My bookings and staff actions refuse it.
 */
export type StaffSession =
  | { status: "anonymous" }
  | { status: "tourist" }
  | { status: "inactive" }
  | { status: "active"; staff: Staff };

export type AccessCode =
  | "unauthenticated"
  | "access_disabled"
  | "must_change_password"
  | "two_step_required"
  | "forbidden";

export type AccessResult = { ok: true; staff: Staff } | { ok: false; code: AccessCode };

export type AccessNeed = {
  role?: StaffRole;
  allowMustChangePassword?: boolean;
  /**
   * Spec 0011 AC-2: lets an admin with NO verified authenticator act at `aal1` (own password and
   * profile only), so a temporary password can be replaced before setup. Once a factor exists, these
   * actions need `aal2` like every other.
   */
  allowBeforeTwoStepSetup?: boolean;
};

/**
 * A session that has not passed the authenticator step but must: every admin (spec 0011) and any
 * agency login that turned two step login on (spec 0023 AC-7).
 */
export function needsTwoStep(staff: Staff): boolean {
  return staff.aal !== "aal2" && (staff.role === "admin" || staff.hasVerifiedFactor);
}

/**
 * Server action gate (spec 0002 AC-8, AC-18; spec 0011 AC-2): an active staff row, the right role,
 * no pending password change, and, for admins, a session that passed the authenticator step. An
 * admin who has an authenticator enters the code before anything else, a password change included.
 */
export function checkAccess(session: StaffSession, need: AccessNeed = {}): AccessResult {
  // A tourist session is no staff login at all (spec 0012 AC-10).
  if (session.status === "anonymous" || session.status === "tourist") {
    return { ok: false, code: "unauthenticated" };
  }
  if (session.status === "inactive") return { ok: false, code: "access_disabled" };
  const { staff } = session;
  if (needsTwoStep(staff) && staff.hasVerifiedFactor) {
    return { ok: false, code: "two_step_required" };
  }
  if (staff.mustChangePassword && !need.allowMustChangePassword) {
    return { ok: false, code: "must_change_password" };
  }
  if (needsTwoStep(staff) && !need.allowBeforeTwoStepSetup) {
    return { ok: false, code: "two_step_required" };
  }
  if (need.role && staff.role !== need.role) return { ok: false, code: "forbidden" };
  return { ok: true, staff };
}

export type StaffPage =
  "login" | "staff" | "access-disabled" | "account" | "two-step" | "admin" | "portal";

export type PageRedirect = { href: string; locale: AppLocale };

/** The two step page: English for admins (AC-14), the visitor's language for agencies (spec 0023). */
function twoStepPage(staff: Staff, locale: AppLocale): PageRedirect {
  return { href: "/account/two-step", locale: staff.role === "admin" ? "en" : locale };
}

/** Where a role lands after sign in. The admin area is English only (AC-14). */
export function homeFor(role: StaffRole, locale: AppLocale): PageRedirect {
  return role === "admin" ? { href: "/admin", locale: "en" } : { href: "/portal", locale };
}

/**
 * Page gate (spec 0002 AC-1, AC-4, AC-8, AC-14; spec 0011 AC-2): null to render the page, else where
 * to send the visitor. Admin pages and the two step page always resolve in English; everything else
 * keeps the visitor's language. An admin at `aal1` reaches only the password page (and only while
 * they have no authenticator yet) and the two step page.
 */
export function staffPageRedirect(
  session: StaffSession,
  page: StaffPage,
  requestedLocale: AppLocale,
): PageRedirect | null {
  const adminTwoStep =
    page === "two-step" && session.status === "active" && session.staff.role === "admin";
  const locale: AppLocale = page === "admin" || adminTwoStep ? "en" : requestedLocale;

  if (page === "login") {
    return session.status === "active" ? { href: "/staff", locale } : null;
  }
  // Spec 0012 AC-10: a tourist never reaches a staff area; My bookings is their home. The login page
  // still shows (a password sign in there lands back on My bookings through /staff).
  if (session.status === "tourist") return { href: "/bookings", locale };
  if (session.status === "anonymous") return { href: "/login", locale };
  if (page === "access-disabled") {
    return session.status === "active" ? { href: "/staff", locale } : null;
  }
  if (session.status === "inactive") return { href: "/access-disabled", locale };

  const { staff } = session;
  if (page === "two-step") {
    if (staff.mustChangePassword && !staff.hasVerifiedFactor) {
      return { href: "/account/password", locale };
    }
    if (staff.role === "admin")
      return needsTwoStep(staff) ? null : { href: "/admin", locale: "en" };
    // Spec 0023 AC-7: an agency enters its code here, or sets up an authenticator by choice (no
    // authenticator yet); once past the code it goes home.
    if (staff.hasVerifiedFactor && staff.aal === "aal2") return homeFor(staff.role, locale);
    return null;
  }
  // The code comes first for a login that already has an authenticator (spec 0011 AC-2).
  if (needsTwoStep(staff) && staff.hasVerifiedFactor) return twoStepPage(staff, locale);
  if (page === "account") return null;
  if (staff.mustChangePassword) return { href: "/account/password", locale };
  if (needsTwoStep(staff)) return twoStepPage(staff, locale);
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
