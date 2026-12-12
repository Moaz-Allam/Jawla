import "server-only";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { hasPasswordSignIn, isTouristClaims } from "./claims";
import {
  type AccessCode,
  type AccessNeed,
  type AssuranceLevel,
  checkAccess,
  type Staff,
  type StaffPage,
  type StaffRole,
  type StaffSession,
  staffPageRedirect,
} from "./access";

// Staff session helpers (spec 0002, AC-4, AC-18). Every check reads the caller's staff row from the
// database through RLS, so a disabled user or agency is cut off on the very next request, whatever
// their access token says. Spec 0011 AC-2: the session also carries the token's assurance level and,
// for admins, whether a verified authenticator exists (asked of Supabase Auth with the user's own
// session); the database refuses admin rights below `aal2` on its own (private.is_admin()), and,
// since spec 0023, any staff rights below `aal2` to a login with an authenticator.

const STAFF_COLUMNS =
  "user_id, role, email, display_name, phone, must_change_password, agency:agencies(id, slug, name, name_ar)";

/** The caller's staff session, read once per request. */
export const getStaffSession = cache(async (): Promise<StaffSession> => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) return { status: "anonymous" };
  // Spec 0012 AC-10: a tourist session is never a staff session, whatever the database says.
  if (isTouristClaims(claims.claims)) return { status: "tourist" };
  // Spec 0012 AC-17: staff need a password sign in. A session made from an emailed code or link
  // (Supabase lets anyone ask for one) gets access disabled; the database refuses it too
  // (private.current_login() checks the same `amr` claim).
  if (!hasPasswordSignIn(claims.claims)) return { status: "inactive" };
  // `aal` is signed into the token by Supabase Auth itself (not user editable metadata).
  const aal: AssuranceLevel = claims.claims.aal === "aal2" ? "aal2" : "aal1";

  const { data: row, error } = await supabase
    .from("staff_members")
    .select(STAFF_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Reading the staff session failed (${error.code}).`);
  if (!row) return { status: "inactive" };

  // Asked of Supabase Auth on every staff request, aal2 included: it also confirms the session still
  // exists, so a token whose session was ended (owner reset, sign out elsewhere, spec 0023 AC-10)
  // goes back to sign in at once instead of waiting for it to expire (G2 security review C1; the
  // database checks admins too). Spec 0023 AC-7: agencies can have an authenticator as well.
  const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
  // A session Supabase Auth already ended (finished in another browser, or an owner reset) is
  // treated as signed out: fail closed, back to the login page.
  if (factorsError && factorsError.status !== undefined && factorsError.status < 500) {
    return { status: "anonymous" };
  }
  if (factorsError) {
    throw new Error(
      `Reading the authenticator list failed (${factorsError.code ?? factorsError.status ?? "unknown"}).`,
    );
  }
  const hasVerifiedFactor = factors.totp.some((factor) => factor.status === "verified");

  const staff: Staff = {
    userId: row.user_id,
    role: row.role as StaffRole,
    email: row.email,
    displayName: row.display_name,
    phone: row.phone,
    mustChangePassword: row.must_change_password,
    agency: row.agency
      ? {
          id: row.agency.id,
          slug: row.agency.slug,
          name: row.agency.name,
          nameAr: row.agency.name_ar,
        }
      : null,
    aal,
    hasVerifiedFactor,
  };
  return { status: "active", staff };
});

/** For staff pages: redirects unless this page is right for the visitor, else returns the session. */
export async function guardStaffPage(page: StaffPage, locale: AppLocale): Promise<StaffSession> {
  const session = await getStaffSession();
  const target = staffPageRedirect(session, page, locale);
  if (target) redirect(target);
  return session;
}

/** For pages that need an active staff member (admin, portal, account). */
export async function requireStaffPage(
  page: "admin" | "portal" | "account" | "two-step",
  locale: AppLocale,
): Promise<Staff> {
  const session = await guardStaffPage(page, locale);
  if (session.status !== "active") {
    // staffPageRedirect never lets a non active session through these pages.
    throw new Error("Staff page rendered without an active staff session.");
  }
  return session.staff;
}

export type GuardFailure = { ok: false; code: AccessCode };

/**
 * For server actions (AC-18): checks the caller's active staff row in the database before anything
 * else, including before any call that uses the secret key. Returns the user scoped client to reuse.
 */
export async function requireStaff(need: AccessNeed = {}) {
  const result = checkAccess(await getStaffSession(), need);
  if (!result.ok) return result;
  return { ok: true as const, staff: result.staff, supabase: await createClient() };
}

export function requireAdmin() {
  return requireStaff({ role: "admin" });
}

/**
 * Agency self service (owner, 2026-12-11; spec 0014 for media): an admin (any agency) or an agency
 * login (its own agency only). With `agencyId` null (an action addressed by a trip, departure, or
 * media id) any agency login passes here; row level security and the guards then limit it to its
 * own rows.
 */
export async function requireListingEditor(agencyId: string | null = null) {
  const guard = await requireStaff();
  if (!guard.ok) return guard;
  if (guard.staff.role === "admin") return guard;
  const own = guard.staff.agency?.id ?? null;
  if (guard.staff.role === "agency" && own !== null && (agencyId === null || agencyId === own)) {
    return guard;
  }
  return { ok: false as const, code: "forbidden" as const };
}
