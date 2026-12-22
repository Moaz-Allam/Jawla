import { describe, expect, it } from "vitest";
import { opsPayoutChangedEmail } from "@/lib/email";

// Spec 0028 AC-8: the team learns that an agency replaced its details, never the details themselves.
describe("opsPayoutChangedEmail", () => {
  it("names the agency, escapes it, and links to its admin page", () => {
    const email = opsPayoutChangedEmail({
      agencyName: "Sample <Tours>",
      adminUrl: "https://leal.world/admin/agencies/a1",
    });
    expect(email.subject).toBe("Sample <Tours> changed its payout details");
    expect(email.html).toContain("Sample &lt;Tours&gt;");
    expect(email.html).not.toContain("<Tours>");
    expect(email.text).toContain("https://leal.world/admin/agencies/a1");
    expect(email.text).not.toMatch(/\{|\d{6,}/);
  });
});
