"use server";

import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import { STAFF_SIGN_IN_ACTION, verifyTurnstile } from "@/lib/bookings/turnstile";
import { staffLockedEmail, staffNewDeviceEmail } from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin, isDeployment, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { hasEffectiveAccess } from "./access";
import { describeDevice, isDeviceId, newDeviceId } from "./device";
import { mapSignInError, type SignInErrorCode } from "./sign-in-errors";
import {
  DEVICE_COOKIE_MAX_AGE,
  deviceCookieName,
  normalizeStaffEmail,
  staffEmailHash,
} from "./staff-email";
import { sendStaffEmail } from "./staff-mail";

// Spec 0023 AC-2, AC-3, AC-9: staff sign in runs here, on the server, so failed attempts can be
// counted (the lock) and the device checked after a good one. The lock counts wrong passwords per
// email from one address (so a stranger elsewhere cannot lock a staff member out), with a higher cap
// per email across all addresses; a password reset clears both. Turnstile keeps scripted guessing
// off the Supabase Auth sign in limit, which all staff share here (one server). Errors are reported
// with a stage and a code only: never the email, the password, or the device id (rule 3).

export type StaffSignInResult =
  | { ok: true }
  | { ok: false; code: SignInErrorCode | "locked" | "bot_check_failed"; minutes?: number };

function report(stage: string, error: unknown) {
  raiseAlert(
    "Staff sign in step failed",
    { stage, error: error instanceof Error ? error.message : "unknown" },
    "error",
  );
}

function pageLocale(value: unknown): AppLocale {
  return value === "ar" ? "ar" : "en";
}

const { failuresPerEmail, failuresAllAddresses, perAddress, windowMinutes } = platform.staffSignIn;

/** The two lock counters of one email, from one address and from all addresses. */
function lockKeys(email: string, address: string) {
  const emailHash = staffEmailHash(email);
  return [
    {
      key: `ssign:fail:${emailHash}:${clientHash(addressKey(address))}`,
      limit: { attempts: failuresPerEmail, windowMinutes },
    },
    {
      key: `ssign:failall:${emailHash}`,
      limit: { attempts: failuresAllAddresses, windowMinutes },
    },
  ] as const;
}

export async function signInStaff(input: {
  email: unknown;
  password: unknown;
  turnstileToken: unknown;
  locale: unknown;
}): Promise<StaffSignInResult> {
  let stage = "limits";
  try {
    const locale = pageLocale(input?.locale);
    const email = normalizeStaffEmail(input?.email);
    const password = typeof input?.password === "string" ? input.password : "";
    if (!email || password.length === 0 || password.length > 200) {
      return { ok: false, code: "invalid_credentials" };
    }

    const address = rawClientAddress(await headers());
    stage = "bot_check";
    const token = typeof input?.turnstileToken === "string" ? input.turnstileToken : "";
    if (!(await verifyTurnstile({ token, remoteIp: address, action: STAFF_SIGN_IN_ACTION }))) {
      return { ok: false, code: "bot_check_failed" };
    }

    stage = "limits";
    const admin = createAdminClient();
    const byAddress = await consumeRateLimit(admin, `ssign:ip:${clientHash(addressKey(address))}`, {
      attempts: perAddress,
      windowMinutes,
    });
    if (!byAddress.ok) {
      raiseAlert("Staff sign in limit reached", { scope: "address" }, "warning");
      return {
        ok: false,
        code: "rate_limited",
        minutes: retryMinutes(byAddress.retryAfterSeconds),
      };
    }

    // AC-3: any email can be locked, so a lock says nothing about whether the email has an account.
    // A browser this login used before is held only by its own address's lock, never by the lock
    // that counts wrong passwords from every address (security review: strangers on many networks
    // must not keep a staff member out of their own browser).
    const locks = lockKeys(email, address);
    const knownDevice = await isKnownDevice(admin, email);
    const locked = await lockedFor(admin, knownDevice ? locks.slice(0, 1) : locks);
    if (locked !== null) return { ok: false, code: "locked", minutes: locked };

    stage = "sign_in";
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const code = mapSignInError(error);
      if (code !== "invalid_credentials") return { ok: false, code };
      stage = "count";
      for (const lock of locks) await consumeRateLimit(admin, lock.key, lock.limit);
      const minutes = await lockedFor(admin, knownDevice ? locks.slice(0, 1) : locks);
      if (minutes === null) return { ok: false, code: "invalid_credentials" };
      // This failure locked the email: tell the account, if it is an active staff login.
      after(() => sendLockedEmail(email, locale, minutes).catch((e) => report("locked_email", e)));
      return { ok: false, code: "locked", minutes };
    }

    stage = "device";
    await checkDevice(supabase, data.user?.email ?? email, data.user?.id ?? "", locale).catch((e) =>
      report("device", e),
    );
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unexpected" };
  }
}

type AdminClient = ReturnType<typeof createAdminClient>;
type UserClient = Awaited<ReturnType<typeof createClient>>;

/** Whether this browser's device cookie is a known device of the login with this email. */
async function isKnownDevice(admin: AdminClient, email: string): Promise<boolean> {
  const device = (await cookies()).get(deviceCookieName())?.value;
  if (!isDeviceId(device)) return false;
  const { data, error } = await admin
    .schema("api")
    .rpc("is_known_staff_device", { p_email: email, p_device: device });
  if (error) throw new Error(`Checking the device failed (${error.code ?? "unknown"}).`);
  return data === true;
}

/** Minutes until sign in opens again, or null when no counter is over its limit. */
async function lockedFor(
  admin: AdminClient,
  locks: ReadonlyArray<{ key: string; limit: { attempts: number; windowMinutes: number } }>,
): Promise<number | null> {
  let seconds = 0;
  for (const lock of locks) {
    const state = await rateLimitRetryAfter(admin, lock.key, lock.limit);
    if (!state.ok) seconds = Math.max(seconds, state.retryAfterSeconds);
  }
  return seconds > 0 ? retryMinutes(seconds) : null;
}

/** AC-9: remembers this browser for the login, and emails the login when it is a new one. */
async function checkDevice(supabase: UserClient, email: string, userId: string, locale: AppLocale) {
  const jar = await cookies();
  const name = deviceCookieName();
  const existing = jar.get(name)?.value;
  const deviceId = isDeviceId(existing) ? existing : newDeviceId();
  if (deviceId !== existing) {
    jar.set(name, deviceId, {
      httpOnly: true,
      secure: isDeployment(),
      sameSite: "lax",
      path: "/",
      maxAge: DEVICE_COOKIE_MAX_AGE,
    });
  }

  const { data: isNew, error } = await supabase
    .schema("api")
    .rpc("note_staff_device", { p_device: deviceId });
  // A password sign in that is no active staff login (a disabled one, a tourist) records nothing.
  if (error) {
    if (error.code === "42501") return;
    throw new Error(`Recording the device failed (${error.code ?? "unknown"}).`);
  }
  if (!isNew) return;

  const userAgent = (await headers()).get("user-agent");
  after(async () => {
    try {
      const { browser, system } = describeDevice(userAgent);
      await sendStaffEmail(
        createAdminClient(),
        {
          to: email,
          email: staffNewDeviceEmail({
            locale,
            at: new Date(),
            browser,
            system,
            resetUrl: `${appOrigin()}${localePath(locale, "/login/forgot")}`,
          }),
          // A hash of the device id, never the id itself (AC-11): the key is sent to Resend.
          idempotencyKey: `staff-new-device:${staffEmailHash(email)}:${createHash("sha256").update(deviceId).digest("hex").slice(0, 16)}`,
          kind: "staff_new_device",
        },
        "notices",
        userId,
      );
    } catch (e) {
      report("new_device_email", e);
    }
  });
}

/** AC-3: the "sign in paused" email, only for a staff login with access, at most once a day. */
async function sendLockedEmail(email: string, locale: AppLocale, minutes: number) {
  const admin = createAdminClient();
  const { data: staff, error } = await admin
    .from("staff_members")
    .select("user_id, role, disabled_at, agency:agencies(disabled_at)")
    .eq("email", email)
    .maybeSingle();
  if (error) throw new Error(`Staff lookup failed (${error.code}).`);
  if (!staff || !hasEffectiveAccess(staff)) return;
  const once = await consumeRateLimit(admin, `smail:locked:${staffEmailHash(email)}`, {
    attempts: platform.staffEmails.lockedPerDay,
    windowMinutes: 24 * 60,
  });
  if (!once.ok) return;
  const day = new Date().toISOString().slice(0, 10);
  await sendStaffEmail(
    admin,
    {
      to: email,
      email: staffLockedEmail({
        locale,
        minutes,
        resetUrl: `${appOrigin()}${localePath(locale, "/login/forgot")}`,
      }),
      idempotencyKey: `staff-locked:${staff.user_id}:${day}`,
      kind: "staff_locked",
    },
    "notices",
    staff.user_id,
  );
}
