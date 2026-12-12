"use server";

import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { platform } from "@/config/platform";
import type { AppLocale } from "@/i18n/routing";
import { addressKey, clientHash, rawClientAddress } from "@/lib/bookings/client-address";
import { consumeRateLimit, rateLimitRetryAfter, retryMinutes } from "@/lib/bookings/rate-limit";
import { sendEmail, staffLockedEmail, staffNewDeviceEmail } from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin, isDeployment, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { describeDevice, isDeviceId, newDeviceId } from "./device";
import { mapSignInError, type SignInErrorCode } from "./sign-in-errors";
import {
  DEVICE_COOKIE_MAX_AGE,
  deviceCookieName,
  normalizeStaffEmail,
  staffEmailHash,
} from "./staff-email";

// Spec 0023 AC-2, AC-3, AC-9: staff sign in runs here, on the server, so failed attempts can be
// counted per email (the lock) and the device checked after a good one. Errors are reported with a
// stage and a code only: never the email, the password, or the device id (rule 3).

export type StaffSignInResult =
  { ok: true } | { ok: false; code: SignInErrorCode | "locked"; minutes?: number };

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

const { failuresPerEmail, perAddress, windowMinutes } = platform.staffSignIn;

export async function signInStaff(input: {
  email: unknown;
  password: unknown;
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

    const admin = createAdminClient();
    const address = rawClientAddress(await headers());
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
    const failKey = `ssign:fail:${staffEmailHash(email)}`;
    const failLimit = { attempts: failuresPerEmail, windowMinutes };
    const lock = await rateLimitRetryAfter(admin, failKey, failLimit);
    if (!lock.ok) {
      return { ok: false, code: "locked", minutes: retryMinutes(lock.retryAfterSeconds) };
    }

    stage = "sign_in";
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const code = mapSignInError(error);
      if (code !== "invalid_credentials") return { ok: false, code };
      stage = "count";
      await consumeRateLimit(admin, failKey, failLimit);
      const now = await rateLimitRetryAfter(admin, failKey, failLimit);
      if (now.ok) return { ok: false, code: "invalid_credentials" };
      // This failure locked the email: tell the account, if it is an active staff login.
      const minutes = retryMinutes(now.retryAfterSeconds);
      after(() => sendLockedEmail(email, locale, minutes).catch((e) => report("locked_email", e)));
      return { ok: false, code: "locked", minutes };
    }

    stage = "device";
    await checkDevice(supabase, data.user?.email ?? email, locale).catch((e) =>
      report("device", e),
    );
    return { ok: true };
  } catch (error) {
    report(stage, error);
    return { ok: false, code: "unexpected" };
  }
}

type UserClient = Awaited<ReturnType<typeof createClient>>;

/** AC-9: remembers this browser for the login, and emails the login when it is a new one. */
async function checkDevice(supabase: UserClient, email: string, locale: AppLocale) {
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
      await sendEmail({
        to: email,
        email: staffNewDeviceEmail({
          locale,
          at: new Date(),
          browser,
          system,
          resetUrl: `${appOrigin()}${localePath(locale, "/login/forgot")}`,
        }),
        idempotencyKey: `staff-new-device:${staffEmailHash(email)}:${deviceId.slice(0, 12)}`,
        kind: "staff_new_device",
      });
    } catch (e) {
      report("new_device_email", e);
    }
  });
}

/** AC-3: the "sign in locked" email, only for an active staff login. */
async function sendLockedEmail(email: string, locale: AppLocale, minutes: number) {
  const admin = createAdminClient();
  const { data: staff, error } = await admin
    .from("staff_members")
    .select("user_id, disabled_at")
    .eq("email", email)
    .maybeSingle();
  if (error) throw new Error(`Staff lookup failed (${error.code}).`);
  if (!staff || staff.disabled_at !== null) return;
  const window = Math.floor(Date.now() / (windowMinutes * 60_000));
  await sendEmail({
    to: email,
    email: staffLockedEmail({
      locale,
      minutes,
      resetUrl: `${appOrigin()}${localePath(locale, "/login/forgot")}`,
    }),
    idempotencyKey: `staff-locked:${staff.user_id}:${window}`,
    kind: "staff_locked",
  });
}
