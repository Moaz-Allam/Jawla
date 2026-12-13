import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";

// Spec 0023 AC-12: staff emails are capped where Resend sends, so they never use up the free plan's
// 100 emails a day that booking emails need; reset links have their own budget.

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
let resend = true;
const sendEmail = vi.fn(async () => ({ status: "sent" as const }));
vi.mock("@/lib/email", () => ({
  sendEmail,
  sendsWithResend: () => resend,
  staffSecurityChangedEmail: () => ({ subject: "s", html: "h", text: "t" }),
}));
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
vi.mock("@/lib/site", () => ({ appOrigin: () => "https://leal.world", localePath: () => "/" }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
const counts = new Map<string, number>();
vi.mock("@/lib/bookings/rate-limit", () => ({
  consumeRateLimit: vi.fn(async (_: unknown, key: string, limit: { attempts: number }) => {
    const next = (counts.get(key) ?? 0) + 1;
    counts.set(key, next);
    return next <= limit.attempts ? { ok: true } : { ok: false, retryAfterSeconds: 60 };
  }),
}));

const { sendStaffEmail } = await import("./staff-mail");

const email = {
  to: "s@example.com",
  email: { subject: "s", html: "h", text: "t" },
  idempotencyKey: "k",
  kind: "staff_new_device",
};
const admin = {} as Parameters<typeof sendStaffEmail>[0];
let userCounter = 0;
/** A different login each time, so only the shared budget counts. */
const nextUser = () => `u${++userCounter}`;

beforeEach(() => {
  resend = true;
  counts.clear();
  sendEmail.mockClear();
  raiseAlert.mockClear();
});

describe("sendStaffEmail", () => {
  it("keeps 30 of Resend's 100 a day for booking emails", () => {
    const { notices, resetLinks } = platform.staffEmails;
    expect(platform.touristSignIn.cap.day + notices.perDay + resetLinks.perDay).toBeLessThanOrEqual(
      70,
    );
  });

  it("skips notices past the hourly cap, with an alert", async () => {
    const { perHour } = platform.staffEmails.notices;
    for (let i = 0; i < perHour; i++)
      await expect(sendStaffEmail(admin, email, "notices", nextUser())).resolves.toBe(true);
    await expect(sendStaffEmail(admin, email, "notices", nextUser())).resolves.toBe(false);
    expect(sendEmail).toHaveBeenCalledTimes(perHour);
    expect(raiseAlert).toHaveBeenCalledWith(
      "Staff email cap reached: an email was skipped",
      { kind: "staff_new_device", budget: "notices" },
      "warning",
    );
  });

  it("skips notices past the daily cap", async () => {
    const { perDay } = platform.staffEmails.notices;
    counts.set("smail:notice:day", perDay);
    await expect(sendStaffEmail(admin, email, "notices", nextUser())).resolves.toBe(false);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("one login gets at most 3 notices a day, so it cannot use up everyone's", async () => {
    const { perLoginPerDay } = platform.staffEmails.notices;
    for (let i = 0; i < perLoginPerDay; i++) {
      await expect(sendStaffEmail(admin, email, "notices", "same")).resolves.toBe(true);
    }
    await expect(sendStaffEmail(admin, email, "notices", "same")).resolves.toBe(false);
    // Another login still gets its notice.
    await expect(sendStaffEmail(admin, email, "notices", "other")).resolves.toBe(true);
  });

  it("refuses a notice that names no login", async () => {
    await expect(sendStaffEmail(admin, email)).rejects.toThrow();
  });

  it("reset links have their own budget: used up notices never block them", async () => {
    counts.set("smail:notice:hour", 1000);
    counts.set("smail:notice:day", 1000);
    await expect(sendStaffEmail(admin, email, "resetLinks")).resolves.toBe(true);
  });

  it("counts nothing where Resend does not send (the local outbox)", async () => {
    resend = false;
    for (let i = 0; i < 50; i++) await sendStaffEmail(admin, email, "notices", nextUser());
    expect(sendEmail).toHaveBeenCalledTimes(50);
    expect(counts.size).toBe(0);
  });
});
