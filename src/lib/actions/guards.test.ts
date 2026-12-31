import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0002 AC-18: every staff server action checks the caller's active staff record in the
// database before doing anything, including before any call that uses the secret key. This runs
// every exported action (so a new one without the check fails here) with the database answering for
// an anonymous caller, an agency user, and a user who still has a temporary password.

const secretKeyClient = vi.fn(() => {
  throw new Error("secret key client used before the staff check");
});
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: secretKeyClient }));
vi.mock("@/lib/supabase/verify-password", () => ({
  verifyPassword: vi.fn(() => {
    throw new Error("password check ran before the staff check");
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let claims: { sub: string; aal?: string; amr?: unknown; app_metadata?: unknown } | null = null;
// Staff sign in with a password (spec 0012 AC-17); a test sets its own `amr` to say otherwise.
const PASSWORD_AMR = [{ method: "password", timestamp: 1764460800 }];
let staffRow: Record<string, unknown> | null = null;
let verifiedFactors: { id: string; status: string }[] = [];
const writes = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: staffRow, error: null }),
      insert: (...args: unknown[]) => (writes(...args), query),
      update: (...args: unknown[]) => (writes(...args), query),
    };
    return {
      auth: {
        getClaims: async () => ({
          data: claims ? { claims: { amr: PASSWORD_AMR, ...claims } } : null,
          error: null,
        }),
        updateUser: (...args: unknown[]) => writes(...args),
        mfa: {
          listFactors: async () => ({
            data: { all: verifiedFactors, totp: verifiedFactors, phone: [] },
            error: null,
          }),
        },
      },
      from: () => query,
    };
  },
}));

const adminActions = await import("@/lib/admin/actions");
const authActions = await import("@/lib/auth/actions");
const tripActions = await import("@/lib/trips/actions");
const mediaActions = await import("@/lib/trips/media-actions");
const formActions = await import("@/lib/trips/standard/actions");
const helperActions = await import("@/lib/trips/helper/actions");
const optionActions = await import("@/lib/trips/standard/option-actions");
const departureActions = await import("@/lib/departures/actions");
const contentActions = await import("@/lib/content/actions");
const agencyActions = await import("@/lib/agencies/actions");
const portalActions = await import("@/lib/portal/actions");
const verificationActions = await import("@/lib/verification/actions");
const operationsActions = await import("@/lib/admin/operations-actions");
const customTripsAdmin = await import("@/lib/custom-trips/admin-actions");
const customTripsAgency = await import("@/lib/custom-trips/agency-actions");
const customTripsOffers = await import("@/lib/custom-trips/offer-actions");
const twoStepActions = await import("@/lib/auth/two-step-actions");
const securityActions = await import("@/lib/auth/security-actions");

type Action = (previous: unknown, formData: FormData) => Promise<unknown>;
const exported = (module: Record<string, unknown>) =>
  Object.entries(module).filter(([, value]) => typeof value === "function") as [string, Action][];

// signOut needs no staff record: it only ends the caller's own session.
const admin = [
  ...exported(adminActions),
  ...exported(tripActions),
  ...exported(mediaActions),
  ...exported(formActions),
  ...exported(helperActions),
  ...exported(optionActions),
  ...exported(departureActions),
  ...exported(contentActions),
  ...exported(agencyActions),
  ...exported(verificationActions),
  ...exported(operationsActions),
  ...exported(customTripsAdmin),
];
// Spec 0014: the logo and media actions serve admins and agency logins (own agency only).
const SELF_MEDIA_BY_AGENCY = [
  "prepareAgencyLogoUpload",
  "setAgencyLogo",
  "prepareAgencyMediaUpload",
  "addAgencyMedia",
];
const SELF_MEDIA_BY_ID = [
  "updateAgencyMediaCaption",
  "moveAgencyMedia",
  "deleteAgencyMedia",
  // Owner 2026-12-11: an agency runs its own trips, their media, and their departures.
  // Spec 0031: the standard trip form.
  "createStandardTrip",
  "saveTripDraft",
  "submitTripForm",
  "requestTripOption",
  // Spec 0038: the trip helper reads a text for one trip.
  "readTripText",
  "updateTrip",
  "setTripStatus",
  "deleteTrip",
  "prepareMediaUpload",
  "addTripMedia",
  "updateMediaCaption",
  "moveTripMedia",
  "deleteTripMedia",
  "createDepartures",
  "updateDeparture",
  "cancelDeparture",
];
// Owner 2026-12-11: an agency edits its own profile text; the form names the agency.
const SELF_PROFILE_BY_FORM = ["updateAgency", "setAgencyTagline", "updateAgencyProfile"];
const selfMedia = admin.filter(([name]) =>
  [...SELF_MEDIA_BY_AGENCY, ...SELF_MEDIA_BY_ID, ...SELF_PROFILE_BY_FORM].includes(name),
);
const adminOnly = admin.filter(([name]) => !selfMedia.some(([other]) => other === name));
// Spec 0023: the security settings. spendRecoveryCode is the documented exception: it runs at aal1
// on the code page, with the caller's own session only (the database checks the code and the
// staff row; no secret key), so it cannot check for a full staff session first.
const security = exported(securityActions).filter(([name]) => name !== "spendRecoveryCode");
// Spec 0007: the agency portal action is for agency logins, so admins are the ones refused. Spec
// 0023 AC-7: so is turning two step sign in off (admins keep it on).
const agencyOnly = [
  ...exported(portalActions),
  ...exported(customTripsAgency),
  ...exported(customTripsOffers),
  ...security.filter(([name]) => name === "turnOffTwoStep"),
];
// Spec 0023 AC-7: recording a two step setup serves every staff role.
const staffActions = [
  ...admin,
  ...agencyOnly,
  ...exported(authActions),
  ...exported(twoStepActions),
  ...security.filter(([name]) => name !== "turnOffTwoStep"),
].filter(([name]) => name !== "signOut");

const agencyUser = {
  user_id: "b1",
  role: "agency",
  email: "agency@test.local",
  display_name: "Agency",
  phone: null,
  must_change_password: false,
  agency: { id: "g1", slug: "g", name: "G", name_ar: null },
};

beforeEach(() => {
  claims = null;
  staffRow = null;
  verifiedFactors = [];
  secretKeyClient.mockClear();
  writes.mockClear();
});

describe("every staff server action checks the database first (AC-18)", () => {
  it("covers every staff action (positions 01 to 03, 06a, 07, 08a, 08b, 11, G2, and spec 0019)", () => {
    expect(staffActions.map(([name]) => name).sort()).toEqual([
      "addAgencyMedia",
      "addBookingNote",
      "addOfferPhoto",
      "addTripMedia",
      "answerOptionRequest",
      "approveAgencyWithoutChecks",
      "cancelBooking",
      "cancelDeparture",
      "changeOwnPassword",
      "createAgency",
      "createDepartures",
      "createDestination",
      "createRecoveryCodes",
      "createStaffUser",
      "createStandardTrip",
      "declineCancellationRequest",
      "deleteAgencyMedia",
      "deleteTrip",
      "deleteTripMedia",
      "issueTemporaryPassword",
      "moveAgencyMedia",
      "moveOfferPhoto",
      "moveTripMedia",
      "openVerificationDocument",
      "prepareAgencyLogoUpload",
      "prepareAgencyMediaUpload",
      "prepareContentImageUpload",
      "prepareMediaUpload",
      "prepareOfferPhoto",
      "prepareVerificationDocument",
      "readTripText",
      "recordTwoStepSetup",
      "removeCustomOffer",
      "removeCustomRequest",
      "removeOfferPhoto",
      "removeVerificationDocument",
      "renameDestination",
      "requestTripOption",
      "reviewTripMedia",
      "saveAgencyVerification",
      "saveMyPlaces",
      "saveOfferDraft",
      "saveTripDraft",
      "saveTripOption",
      "saveVerificationItem",
      "sendOffer",
      "setAgencyDisabled",
      "setAgencyLogo",
      "setAgencyTagline",
      "setCustomTrips",
      "setDepartureSeats",
      "setDestinationImage",
      "setDestinationImageCredit",
      "setHeroImage",
      "setStaffDisabled",
      "setTripFeatured",
      "setTripOptionActive",
      "setTripStatus",
      "setVerificationDocument",
      "signOutOtherSessions",
      "submitTripForm",
      "turnOffTwoStep",
      "updateAgency",
      "updateAgencyMediaCaption",
      "updateAgencyProfile",
      "updateDeparture",
      "updateMediaCaption",
      "updateOwnProfile",
      "updateSettlements",
      "updateTrip",
      "withdrawOffer",
    ]);
  });

  it.each(staffActions)("%s refuses an anonymous caller", async (_name, action) => {
    await expect(action(null, new FormData())).resolves.toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(secretKeyClient).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(staffActions)(
    "%s refuses a signed in user with no active staff row",
    async (_n, action) => {
      claims = { sub: "x1" };
      await expect(action(null, new FormData())).resolves.toEqual({
        ok: false,
        code: "access_disabled",
      });
      expect(secretKeyClient).not.toHaveBeenCalled();
    },
  );

  it.each(staffActions)(
    "%s refuses a staff row whose session came from an emailed code (spec 0012 AC-17)",
    async (_n, action) => {
      claims = { sub: "b1", amr: [{ method: "otp", timestamp: 1764460800 }] };
      staffRow = agencyUser;
      await expect(action(null, new FormData())).resolves.toEqual({
        ok: false,
        code: "access_disabled",
      });
      expect(secretKeyClient).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
    },
  );

  it.each(staffActions)("%s refuses a tourist session (spec 0012 AC-10)", async (_n, action) => {
    claims = { sub: "t1", app_metadata: { account: "tourist" } };
    await expect(action(null, new FormData())).resolves.toEqual({
      ok: false,
      code: "unauthenticated",
    });
    expect(secretKeyClient).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(agencyOnly)("%s refuses an admin", async (_name, action) => {
    claims = { sub: "a1", aal: "aal2" };
    staffRow = { ...agencyUser, user_id: "a1", role: "admin", agency: null };
    await expect(action(null, new FormData())).resolves.toEqual({ ok: false, code: "forbidden" });
    expect(secretKeyClient).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(adminOnly)("%s refuses an agency user", async (_name, action) => {
    claims = { sub: "b1" };
    staffRow = agencyUser;
    await expect(action(null, new FormData())).resolves.toEqual({ ok: false, code: "forbidden" });
    expect(secretKeyClient).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(selfMedia.filter(([name]) => SELF_MEDIA_BY_AGENCY.includes(name)))(
    "%s refuses an agency user for an agency that is not its own (spec 0014)",
    async (_name, action) => {
      claims = { sub: "b1" };
      staffRow = agencyUser;
      await expect(
        action({ agencyId: "a0000000-0000-4000-8000-000000000002" }, new FormData()),
      ).resolves.toEqual({
        ok: false,
        code: "forbidden",
      });
      expect(secretKeyClient).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
    },
  );

  it.each(selfMedia.filter(([name]) => SELF_PROFILE_BY_FORM.includes(name)))(
    "%s refuses an agency user for an agency that is not its own (owner 2026-12-11)",
    async (_name, action) => {
      claims = { sub: "b1" };
      staffRow = agencyUser;
      const form = new FormData();
      form.set("id", "a0000000-0000-4000-8000-000000000002");
      await expect(action(null, form)).resolves.toEqual({ ok: false, code: "forbidden" });
      expect(secretKeyClient).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
    },
  );

  it.each(selfMedia.filter(([name]) => SELF_MEDIA_BY_ID.includes(name)))(
    "%s lets an agency user through only to row level security, never the secret key (spec 0014)",
    async (_name, action) => {
      claims = { sub: "b1" };
      staffRow = agencyUser;
      const result = (await action(null, new FormData())) as { ok: boolean };
      expect(result.ok).toBe(false);
      expect(secretKeyClient).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
    },
  );

  it.each(staffActions.filter(([name]) => name !== "changeOwnPassword"))(
    "%s refuses a user who still has a temporary password (AC-8)",
    async (_name, action) => {
      claims = { sub: "b1" };
      staffRow = { ...agencyUser, must_change_password: true };
      await expect(action(null, new FormData())).resolves.toEqual({
        ok: false,
        code: "must_change_password",
      });
      expect(secretKeyClient).not.toHaveBeenCalled();
    },
  );

  // Spec 0011 AC-2: a password only (aal1) admin session gets `two_step_required` before any work,
  // including before any secret key call. Own password and profile are the one exception, and only
  // while the admin has no verified authenticator (to replace a temporary password before setup).
  const ownAccount = new Set(["changeOwnPassword", "updateOwnProfile"]);
  const adminRow = { ...agencyUser, user_id: "a1", role: "admin", agency: null };

  it.each(admin)("%s refuses an admin at aal1 (two step required)", async (_name, action) => {
    for (const aal of [undefined, "aal1"]) {
      for (const factors of [[], [{ id: "f1", status: "verified" }]]) {
        claims = aal ? { sub: "a1", aal } : { sub: "a1" };
        staffRow = adminRow;
        verifiedFactors = factors;
        await expect(action(null, new FormData())).resolves.toEqual({
          ok: false,
          code: "two_step_required",
        });
      }
    }
    expect(secretKeyClient).not.toHaveBeenCalled();
    expect(writes).not.toHaveBeenCalled();
  });

  it.each(exported(authActions).filter(([name]) => ownAccount.has(name)))(
    "%s needs aal2 once the admin has an authenticator, and not before",
    async (_name, action) => {
      claims = { sub: "a1", aal: "aal1" };
      staffRow = adminRow;
      verifiedFactors = [{ id: "f1", status: "verified" }];
      await expect(action(null, new FormData())).resolves.toEqual({
        ok: false,
        code: "two_step_required",
      });

      verifiedFactors = [];
      // Past the guard: the empty form fails validation, never a refusal code.
      const result = (await action(null, new FormData())) as { ok: boolean; code?: string };
      expect(result.ok).toBe(false);
      expect(result.code).not.toBe("two_step_required");
      expect(secretKeyClient).not.toHaveBeenCalled();
      expect(writes).not.toHaveBeenCalled();
    },
  );

  it("an admin with an authenticator at aal1 is asked for the code even with a temporary password", async () => {
    const [, changeOwnPassword] = exported(authActions).find(([n]) => n === "changeOwnPassword")!;
    claims = { sub: "a1", aal: "aal1" };
    staffRow = { ...adminRow, must_change_password: true };
    verifiedFactors = [{ id: "f1", status: "verified" }];
    await expect(changeOwnPassword(null, new FormData())).resolves.toEqual({
      ok: false,
      code: "two_step_required",
    });
  });
});
