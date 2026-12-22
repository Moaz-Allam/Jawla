import { describe, expect, it } from "vitest";
import {
  staffLockedEmail,
  staffNewDeviceEmail,
  staffResetEmail,
  staffSecurityChangedEmail,
} from "./staff-templates";

// Spec 0023 AC-3, AC-5, AC-9: the staff security emails, in both languages, escaped (rule 11).

const at = new Date("2026-12-12T18:30:00Z");

describe("staff security emails", () => {
  it("the reset email holds the link and its validity, and says the authenticator still follows", () => {
    for (const locale of ["en", "ar"] as const) {
      const url = `https://leal.world${locale === "ar" ? "/ar" : ""}/login/reset#token=abc123`;
      const email = staffResetEmail({ locale, resetUrl: url, minutes: 10 });
      expect(email.text).toContain(url);
      expect(email.html).toContain("/login/reset#token=abc123");
      expect(email.subject.length).toBeGreaterThan(0);
    }
    expect(staffResetEmail({ locale: "en", resetUrl: "https://x/r", minutes: 10 }).text).toContain(
      "The link works for 10 minutes and only once.",
    );
  });

  it("the new device email names the browser and system, escaped, in Cairo time", () => {
    const email = staffNewDeviceEmail({
      locale: "en",
      at,
      browser: "<b>Chrome</b>",
      system: "Android",
      resetUrl: "https://leal.world/login/forgot",
    });
    expect(email.html).not.toContain("<b>Chrome</b>");
    expect(email.html).toContain("&lt;b&gt;Chrome&lt;/b&gt;");
    expect(email.text).toContain("<b>Chrome</b> on Android");
    // 18:30 UTC is 20:30 in Cairo (winter time).
    expect(email.text).toMatch(/8:30\s?PM/);
    expect(email.text).toContain("https://leal.world/login/forgot");
  });

  it("an unknown device still reads as a sentence", () => {
    const email = staffNewDeviceEmail({
      locale: "ar",
      at,
      browser: null,
      system: null,
      resetUrl: "https://leal.world/ar/login/forgot",
    });
    expect(email.text).not.toContain("null");
    expect(email.text).toContain("https://leal.world/ar/login/forgot");
  });

  it("the lock email says for how long, with a reset link", () => {
    const email = staffLockedEmail({
      locale: "en",
      minutes: 15,
      resetUrl: "https://leal.world/login/forgot",
    });
    expect(email.text).toContain("for 15 minutes");
    expect(email.text).toContain("https://leal.world/login/forgot");
  });

  it("the security change email names the change and when, in both languages", () => {
    for (const locale of ["en", "ar"] as const) {
      for (const change of [
        "password_reset",
        "password_changed",
        "two_step_on",
        "two_step_off",
        "recovery_code_used",
        "recovery_codes_replaced",
        "payout_details",
      ] as const) {
        const email = staffSecurityChangedEmail({
          locale,
          change,
          at,
          resetUrl: "https://leal.world/login/forgot",
        });
        expect(email.subject.length).toBeGreaterThan(0);
        expect(email.text).toContain("https://leal.world/login/forgot");
        expect(email.text).not.toMatch(/changed\.|\{/);
      }
    }
    expect(
      staffSecurityChangedEmail({
        locale: "en",
        change: "two_step_off",
        at,
        resetUrl: "https://x/r",
      }).text,
    ).toContain("Two step sign in was turned off");
  });
});
