import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  cancellationRequestEmail,
  confirmationEmail,
  opsAlertEmail,
  opsBookingEmail,
  refundEmail,
  reviewRequestEmail,
  touristSignInEmail,
  type ConfirmationEmailData,
  type OpsBookingEmailData,
} from "./templates";
import {
  EmailSendError,
  outboxFileName,
  resolveEmailSettings,
  sendWithResend,
  writeToOutbox,
} from "./transport";

// Intl puts no break spaces and direction marks around currencies; compare plain text.
const plain = (value: string) =>
  value.replace(/[\u00a0\u202f]/g, " ").replace(/[\u200e\u200f\u061c]/g, "");

const BOOKING_ID = "0a4f8a52-6f1d-4b1e-8d1b-5c3b7b0f9e21";

const confirmation: ConfirmationEmailData = {
  locale: "en",
  reference: "BK-7KQ2MX",
  tripTitle: "Sunrise Balloon <script>alert(1)</script>",
  agencyName: "Nile & Sons",
  departsAt: "2026-10-16T03:00:00.000Z",
  adults: 2,
  children: 1,
  totalPiasters: 750_000,
  pickupArea: "Luxor West Bank",
  pickupInstructions: 'Meet at the "Blue" gate',
  itinerary: [
    { title: "Hotel pickup", time: "05:30" },
    { day: 1, time: "06:00", title: "Lift off", details: "About 45 minutes in the air" },
  ],
  mandatoryFees: [
    { label: "Park entry", per: "person", amountPiasters: 30_000 },
    { label: "Boat", per: "booking", amountPiasters: 50_000 },
  ],
  freeCancellationHours: 24,
  bookingUrl: "https://leal.world/bookings/BK-7KQ2MX?token=abc&x=1",
  supportUrl: "https://wa.me/201001234567?text=Hi",
  myBookingsUrl: "https://leal.world/bookings",
};

describe("resolveEmailSettings (AC-35)", () => {
  it("uses the outbox locally and in CI, with local defaults", () => {
    expect(resolveEmailSettings({})).toEqual({
      mode: "outbox",
      dir: ".outbox",
      from: "Leal <bookings@leal.local>",
      ops: "ops@leal.local",
    });
  });

  it("uses Resend on deployments only with its key and sender", () => {
    const env = {
      VERCEL_ENV: "production",
      RESEND_API_KEY: "re_x",
      EMAIL_FROM: "Leal <bookings@leal.world>",
    };
    expect(resolveEmailSettings({ ...env, OPS_EMAIL: "info@leal.world" })).toEqual({
      mode: "resend",
      apiKey: "re_x",
      from: "Leal <bookings@leal.world>",
      ops: "info@leal.world",
    });
    expect(resolveEmailSettings(env)).toMatchObject({ mode: "resend", ops: null });
  });

  it("is off on a deployment without settings, with the outbox, or with an unknown provider", () => {
    expect(resolveEmailSettings({ VERCEL_ENV: "preview" })).toMatchObject({
      mode: "off",
      reason: "not_configured",
    });
    expect(
      resolveEmailSettings({ VERCEL_ENV: "production", RESEND_API_KEY: "re_x" }),
    ).toMatchObject({
      mode: "off",
    });
    expect(resolveEmailSettings({ VERCEL_ENV: "preview", EMAIL_PROVIDER: "outbox" })).toMatchObject(
      {
        mode: "off",
        reason: "outbox_refused",
      },
    );
    expect(resolveEmailSettings({ EMAIL_PROVIDER: "smtp" })).toMatchObject({
      mode: "off",
      reason: "unknown_provider",
    });
  });
});

describe("sendWithResend", () => {
  const settings = {
    mode: "resend" as const,
    apiKey: "re_secret",
    from: "Leal <b@leal.world>",
    ops: null,
  };
  const message = {
    to: "tourist@example.com",
    email: { subject: "S", html: "<p>H</p>", text: "T" },
    idempotencyKey: `${BOOKING_ID}:confirmation`,
    kind: "confirmation",
  };

  function fetchAnswering(status: number, body: unknown = { id: "em_1" }) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fn = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(body), { status });
    }) as typeof fetch;
    return { fn, calls };
  }

  it("posts to Resend with the idempotency key", async () => {
    const { fn, calls } = fetchAnswering(200);
    await sendWithResend(settings, message, fn);
    expect(calls[0]!.url).toBe("https://api.resend.com/emails");
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer re_secret");
    expect(headers["Idempotency-Key"]).toBe(`${BOOKING_ID}:confirmation`);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({
      from: "Leal <b@leal.world>",
      to: ["tourist@example.com"],
      subject: "S",
      html: "<p>H</p>",
      text: "T",
    });
  });

  it("treats a key already used for another payload as sent, but not one still in flight", async () => {
    const used = { statusCode: 409, name: "invalid_idempotent_request", message: "x" };
    await expect(
      sendWithResend(settings, message, fetchAnswering(409, used).fn),
    ).resolves.toBeUndefined();
    const inFlight = { statusCode: 409, name: "concurrent_idempotent_requests", message: "x" };
    await expect(
      sendWithResend(settings, message, fetchAnswering(409, inFlight).fn),
    ).rejects.toThrow(/not confirmed/);
  });

  it("throws on refusal or no answer, without the key or address", async () => {
    const refused: Error = await sendWithResend(settings, message, fetchAnswering(422).fn).catch(
      (e) => e,
    );
    expect(refused).toBeInstanceOf(EmailSendError);
    expect(refused.message).not.toContain("re_secret");
    expect(refused.message).not.toContain("tourist@example.com");
    const down = (async () => {
      throw new Error("ECONNRESET");
    }) as typeof fetch;
    await expect(sendWithResend(settings, message, down)).rejects.toThrow(EmailSendError);
  });
});

describe("outbox", () => {
  it("writes one file per idempotency key and never a second", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "leal-outbox-"));
    const settings = {
      mode: "outbox" as const,
      dir,
      from: "Leal <b@leal.local>",
      ops: "ops@leal.local",
    };
    const message = {
      to: "t@example.com",
      email: { subject: "First", html: "<p>1</p>", text: "1" },
      idempotencyKey: `${BOOKING_ID}:confirmation`,
      kind: "confirmation",
    };
    await writeToOutbox(settings, message);
    await writeToOutbox(settings, { ...message, email: { subject: "Second", html: "", text: "" } });

    const files = await readdir(dir);
    expect(files).toEqual([outboxFileName(message.idempotencyKey)]);
    const saved = JSON.parse(await readFile(path.join(dir, files[0]!), "utf8"));
    expect(saved).toMatchObject({ kind: "confirmation", to: "t@example.com", subject: "First" });
  });
});

describe("confirmation email (AC-29)", () => {
  const email = confirmationEmail(confirmation);

  it("carries the booking page content in English", () => {
    // Subjects are plain text: the title stays as typed (escaping is for the HTML only).
    expect(email.subject).toBe(
      "Booking confirmed: Sunrise Balloon <script>alert(1)</script> on Fri, Oct 16, 2026 (BK-7KQ2MX)",
    );
    for (const expected of [
      "Booking confirmed",
      "BK-7KQ2MX",
      "Nile & Sons",
      "06:00 Egypt time",
      "2 adults, 1 child",
      "EGP 7,500",
      "Luxor West Bank",
      'Meet at the "Blue" gate',
      "Pickup time is the departure time.",
      "Day 1",
      "06:00 · Lift off: About 45 minutes in the air",
      "05:30 · Hotel pickup",
      "Park entry: EGP 300 per person",
      "Boat: EGP 500 per booking",
      "Free cancellation until 24 hours before departure.",
      "No refund within 24 hours of departure.",
      "https://leal.world/bookings/BK-7KQ2MX?token=abc&x=1",
      "https://wa.me/201001234567?text=Hi",
      // Spec 0012 AC-13 (amends AC-29): every booking, after signing in with this email.
      "See all your bookings any time: sign in with this email at https://leal.world/bookings",
    ]) {
      expect(plain(email.text)).toContain(expected);
    }
    expect(email.subject).toMatch(/^Booking confirmed: .+ \(BK-7KQ2MX\)$/);
  });

  it("lists what to bring for a trip from the standard form, escaped (spec 0031)", () => {
    const bring = ["Swimwear, worn under your clothes", "A <b>towel</b>"];
    const listed = confirmationEmail({ ...confirmation, bring });
    expect(plain(listed.text)).toContain("What to bring\n- Swimwear, worn under your clothes");
    expect(listed.html).toContain("A &lt;b&gt;towel&lt;/b&gt;");
    expect(listed.html).not.toContain("<b>towel</b>");
    for (const none of [email, confirmationEmail({ ...confirmation, bring: [] })]) {
      expect(none.text).not.toContain("What to bring");
    }
  });

  it("escapes every value in the HTML", () => {
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("Sunrise Balloon &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("Nile &amp; Sons");
    expect(email.html).toContain("Meet at the &quot;Blue&quot; gate");
    expect(email.html).toContain('href="https://leal.world/bookings/BK-7KQ2MX?token=abc&amp;x=1"');
    // Spec 0012 AC-13: the My bookings address is a link.
    expect(email.html).toContain('<a href="https://leal.world/bookings" style=');
  });

  it("is right to left in Arabic, with trip content marked English and Western digits", () => {
    const arabic = confirmationEmail({ ...confirmation, locale: "ar", supportUrl: null });
    expect(arabic.html).toContain('<html lang="ar" dir="rtl">');
    expect(arabic.html).toContain('<body dir="rtl"');
    expect(arabic.html).toContain('<span lang="en" dir="auto">Luxor West Bank</span>');
    expect(arabic.subject).toMatch(/^تم تأكيد الحجز: /);
    expect(arabic.text).toContain("بتوقيت مصر");
    expect(arabic.text).toContain("06:00");
    expect(arabic.text).toContain("دعم واتساب قريبًا.");
    expect(arabic.text).not.toMatch(/[٠-٩]/);
  });

  // Spec 0020 AC-1: the sign in button, its note with the time it works, both escaped.
  it("offers 'Sign in and save my details' once for the set hours, only when given a link", () => {
    const url = "https://leal.world/bookings/BK-7KQ2MX/sign-in?token=1796000000.abc&x=1";
    const english = confirmationEmail({ ...confirmation, signIn: { url, hours: 1 } });
    expect(plain(english.text)).toContain(`Sign in and save my details: ${url}`);
    expect(plain(english.text)).toContain(
      "One press signs you in to Leal with this email and saves your name, phone, and nationality for your next booking. It works once, within 1 hour of this email; after that, sign in with your email any time. Only you should use it.",
    );
    expect(english.html).toContain(
      'href="https://leal.world/bookings/BK-7KQ2MX/sign-in?token=1796000000.abc&amp;x=1"',
    );
    expect(english.html).toContain(">Sign in and save my details</a>");
    expect(plain(confirmationEmail({ ...confirmation, signIn: { url, hours: 3 } }).text)).toContain(
      "within 3 hours of this email",
    );
    const arabic = confirmationEmail({ ...confirmation, locale: "ar", signIn: { url, hours: 2 } });
    expect(arabic.text).toContain(`سجّل الدخول واحفظ بياناتي: ${url}`);
    expect(arabic.text).toContain("خلال ساعتين من هذه الرسالة");
    for (const without of [email, confirmationEmail({ ...confirmation, signIn: null })]) {
      expect(without.text).not.toContain("Sign in and save my details");
      expect(without.html).not.toContain("/sign-in?token=");
    }
  });

  it("leaves out empty sections", () => {
    const bare = confirmationEmail({
      ...confirmation,
      itinerary: [],
      mandatoryFees: [],
      pickupInstructions: null,
      children: 0,
    });
    expect(bare.text).not.toContain("Itinerary");
    expect(bare.text).not.toContain("Paid on site");
    expect(bare.text).not.toContain("How to meet");
    expect(bare.text).toContain("Travelers: 2 adults\n");
  });
});

describe("tourist sign in email (spec 0012 AC-4, spec 0021)", () => {
  const data = { locale: "en" as const, code: "04817263" };

  it("carries the code and how long it works, in English", () => {
    const email = touristSignInEmail(data);
    expect(email.subject).toBe("Your Leal sign in code");
    for (const expected of [
      "Your sign in code",
      "04817263",
      "This code works for 10 minutes and only once.",
      "If you did not ask for this, ignore this email.",
    ]) {
      expect(email.text).toContain(expected);
    }
    expect(email.html).toContain(">04817263</p>");
  });

  it("has no sign in link or button, in either language (spec 0021: login CSRF)", () => {
    for (const locale of ["en", "ar"] as const) {
      const email = touristSignInEmail({ ...data, locale });
      expect(email.text).not.toMatch(/https?:\/\//);
      expect(email.html).not.toContain("<a ");
      expect(email.html).not.toContain("sign-in");
    }
  });

  it("is right to left in Arabic, with the code left to right in Western digits", () => {
    const email = touristSignInEmail({ ...data, locale: "ar" });
    expect(email.html).toContain('<html lang="ar" dir="rtl">');
    expect(email.html).toContain('<p dir="ltr"');
    expect(email.subject).toBe("رمز تسجيل الدخول إلى Leal");
    expect(email.text).toContain("04817263");
    expect(email.text).toContain("10 دقائق");
    expect(email.text).not.toMatch(/[٠-٩]/);
  });

  it("names no booking, trip, or agency", () => {
    const email = touristSignInEmail(data);
    expect(email.text).not.toMatch(/BK-|trip|agency/i);
  });
});

describe("refund email (AC-24)", () => {
  it("says the refund is on its way for exactly the captured amount", () => {
    const email = refundEmail({
      locale: "en",
      reference: "BK-7KQ2MX",
      tripTitle: "Sunrise Balloon",
      departsAt: confirmation.departsAt,
      refund: { amountPiasters: 750_000, currency: "EGP" },
      bookingUrl: confirmation.bookingUrl,
      supportUrl: null,
    });
    expect(email.subject).toBe(
      "We couldn't confirm your booking BK-7KQ2MX: full refund on its way",
    );
    expect(plain(email.text)).toContain(
      "We couldn't confirm your booking. A full refund of EGP 7,500 is on its way.",
    );
  });

  it("shows another captured currency as captured, in Arabic too", () => {
    const email = refundEmail({
      locale: "ar",
      reference: "BK-7KQ2MX",
      tripTitle: "Sunrise Balloon",
      departsAt: confirmation.departsAt,
      refund: { amountPiasters: 1_000, currency: "USD" },
      bookingUrl: confirmation.bookingUrl,
      supportUrl: null,
    });
    expect(email.text).toMatch(/10\.00/);
    expect(email.html).toContain('dir="rtl"');
  });
});

describe("cancellation request email (spec 0019, owner 2026-12-10)", () => {
  const request = {
    locale: "en" as const,
    reference: "BK-7KQ2MX",
    tripTitle: confirmation.tripTitle,
    departsAt: confirmation.departsAt,
    bookingUrl: confirmation.bookingUrl,
    supportUrl: confirmation.supportUrl,
  };

  it("says a request came with the booking link, that nothing changes yet, and how to object", () => {
    const email = cancellationRequestEmail(request);
    expect(email.subject).toBe("Cancellation requested for booking BK-7KQ2MX");
    expect(email.text).toContain("sent with the link from your booking email");
    expect(email.text).toContain("Nothing changes until our team reviews it");
    expect(email.text).toContain("If you sent it, there's nothing else to do.");
    expect(email.text).toContain(
      "If you didn't, message us on WhatsApp so we can keep your booking: https://wa.me/201001234567?text=Hi",
    );
    expect(email.html).toContain('<a href="https://wa.me/201001234567?text=Hi"');
    expect(email.html).toContain("https://leal.world/bookings/BK-7KQ2MX?token=abc&amp;x=1");
    // Trip text is escaped (rule 11).
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("points to support without a WhatsApp number, and reads right to left in Arabic", () => {
    const email = cancellationRequestEmail({ ...request, locale: "ar", supportUrl: null });
    expect(email.subject).toBe("طلب إلغاء للحجز BK-7KQ2MX");
    expect(email.html).toContain('dir="rtl"');
    expect(email.text).toContain("تواصل مع فريق الدعم في أقرب وقت");
    expect(email.html).not.toContain("wa.me");
  });
});

describe("review request email (spec 0022 AC-5)", () => {
  const request = {
    locale: "en" as const,
    reference: "BK-7KQ2MX",
    tripTitle: confirmation.tripTitle,
    reviewUrl: "https://leal.world/bookings/BK-7KQ2MX/open?token=abc&x=1#review",
  };

  it("asks once, with one button to the booking's review card, every value escaped", () => {
    const email = reviewRequestEmail(request);
    expect(email.subject).toBe(`How was ${confirmation.tripTitle}?`);
    expect(email.text).toContain("How was your trip?");
    expect(email.text).toContain(
      "Review your trip: https://leal.world/bookings/BK-7KQ2MX/open?token=abc&x=1#review",
    );
    expect(email.text).toContain(
      "This is the only email we'll send you about reviewing this trip.",
    );
    expect(email.html).toContain(
      'href="https://leal.world/bookings/BK-7KQ2MX/open?token=abc&amp;x=1#review"',
    );
    expect(email.html.match(/<a /g)).toHaveLength(1);
    // Trip text is escaped (rule 11).
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("reads right to left in Arabic, with the Arabic title the caller chose", () => {
    const email = reviewRequestEmail({ ...request, locale: "ar", tripTitle: "رحلة الأقصر" });
    expect(email.subject).toBe("كيف كانت رحلة الأقصر؟");
    expect(email.html).toContain('dir="rtl"');
    expect(email.text).toContain("قيّم رحلتك");
  });
});

describe("ops emails carry no tourist personal data (rule 3, AC-29)", () => {
  // A whole booking with contacts, as a caller might hold it: the template must ignore them.
  const booking = {
    reference: "BK-7KQ2MX",
    tripTitle: "Sunrise Balloon",
    departsAt: confirmation.departsAt,
    adults: 2,
    children: 1,
    totalPiasters: 750_000,
    tripHidden: false,
    adminUrl: "https://leal.world/admin/trips/t1/departures/d1",
    leadName: "Amira Hassan",
    leadEmail: "amira@example.com",
    leadPhone: "+201001234567",
    leadNationality: "EG",
  };
  const pii = ["Amira", "amira@example.com", "+201001234567", "1001234567"];

  it("ops booking email", () => {
    const email = opsBookingEmail(booking as OpsBookingEmailData);
    expect(email.subject).toMatch(/^New booking BK-7KQ2MX: Sunrise Balloon, /);
    expect(plain(email.text)).toContain("2 adults, 1 children");
    expect(plain(email.text)).toContain("EGP 7,500");
    expect(plain(email.text)).toContain(booking.adminUrl);
    for (const value of pii) {
      expect(email.html).not.toContain(value);
      expect(email.text).not.toContain(value);
      expect(email.subject).not.toContain(value);
    }
  });

  it("opens with a warning when the trip was hidden (AC-34)", () => {
    const email = opsBookingEmail({ ...booking, tripHidden: true });
    expect(email.subject).toMatch(/^ATTENTION trip hidden: New booking BK-7KQ2MX/);
    expect(email.text.split("\n")[0]).toContain(
      "ATTENTION: booking BK-7KQ2MX was confirmed while its trip was hidden",
    );
  });

  it("ops alerts name the reference and the action", () => {
    const started = opsAlertEmail({
      reason: "refund_started",
      reference: "BK-7KQ2MX",
      detail: "seats_unavailable",
      amount: { amountPiasters: 750_000, currency: "EGP" },
      adminUrl: booking.adminUrl,
    });
    expect(started.subject).toBe("Action needed: BK-7KQ2MX automatic refund (seats_unavailable)");
    expect(plain(started.text)).toContain("EGP 7,500");

    const stuck = opsAlertEmail({
      reason: "refund_stuck",
      reference: "BK-7KQ2MX",
      detail: null,
      amount: { amountPiasters: 750_000, currency: "EGP" },
      adminUrl: null,
    });
    expect(stuck.subject).toBe("Action needed: BK-7KQ2MX refund needs a manual refund");
    expect(stuck.text).toContain("XPay dashboard");
    for (const value of pii) expect(started.text + stuck.text).not.toContain(value);
  });
});
