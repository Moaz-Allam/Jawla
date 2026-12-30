import { beforeEach, describe, expect, it, vi } from "vitest";
import { platform } from "@/config/platform";
import { createSupabaseMock } from "@/lib/bookings/supabase-mock.test-helper";

// Spec 0033 AC-22, AC-23: who is emailed comes from the database one at a time, an email is marked only
// after it was accepted, the caps count only on Resend, and nothing here ever throws.

const db = createSupabaseMock();
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => db.client }));
vi.mock("./queries", async () => {
  type Row = { name: string; name_ar?: string | null };
  return {
    namesIn: (value: unknown, locale: string) =>
      ((value ?? []) as Row[]).map((row) => ({
        name: (locale === "ar" && row.name_ar) || row.name,
      })),
  };
});
const raiseAlert = vi.fn();
vi.mock("@/lib/observability/alerts", () => ({ raiseAlert }));
type Sent = {
  to: string;
  kind: string;
  idempotencyKey: string;
  email: { subject: string; html: string; text: string };
};
const sendEmail = vi.fn(async (input: Sent) => (void input, { status: "sent" }));
const emailStatus = vi.fn(() => ({ on: true }));
const sendsWithResend = vi.fn(() => true);
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
  emailStatus,
  sendsWithResend,
}));

const { emailOffers, emailRequest, emailWhatIsDue } = await import("./emails");
const { EmailSendError } = await import("@/lib/email");
/** The pauses of a run, in milliseconds; none of them is really waited for. */
const pauses: number[] = [];

const REQUEST = "c0000000-0000-4000-8000-000000000001";
const AGENCY = "a0000000-0000-4000-8000-000000000001";
const OFFER = "c0000000-0000-4000-8000-000000000002";
const brief = {
  id: REQUEST,
  trip_date: "2027-02-01",
  flexible: true,
  nights: 2,
  group_type: "family",
  adults: 2,
  child_ages: [7, 4],
  places: [{ name: "Dahab", name_ar: "دهب" }],
  activities: [{ name: "Snorkeling", name_ar: "سنوركلينج" }],
  own_count: 1,
  closes_at: "2027-01-06T10:00:00Z",
};
const offer = (change = {}) => ({
  id: OFFER,
  version: 1,
  changed: false,
  agency: { name: "Nile Tours", name_ar: "رحلات النيل" },
  total_piasters: 1_500_000,
  date: "2027-02-01",
  ...change,
});
/** Each call takes the next row; then there is nobody left. */
function queue(name: string, ...rows: unknown[]) {
  db.answerRpc(name, () => ({ data: rows.length > 0 ? [rows.shift()] : [], error: null }));
}
const agency = { agency_id: AGENCY, email: "ops@nile.example", requests: [brief] };
const traveler = (change = {}) => ({
  request_id: REQUEST,
  email: "mona@example.com",
  locale: "en",
  offers: [offer()],
  ...change,
});
const mails = () => sendEmail.mock.calls.map(([input]) => input);

beforeEach(() => {
  vi.clearAllMocks();
  pauses.length = 0;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((done: () => void, ms: number) => {
    pauses.push(ms);
    done();
    return 0;
  }) as unknown as typeof setTimeout);
  db.reset();
  emailStatus.mockReturnValue({ on: true });
  sendsWithResend.mockReturnValue(true);
  sendEmail.mockResolvedValue({ status: "sent" });
});

describe("a new request (AC-22)", () => {
  it("goes to each agency once, in both languages, and is marked after it was accepted", async () => {
    queue("custom_agency_email_next", agency, { ...agency, agency_id: "a2", email: "b@x.example" });
    expect(await emailRequest(REQUEST)).toBe(2);
    const [first, second] = mails();
    expect(first).toMatchObject({
      to: "ops@nile.example",
      kind: "custom_request",
      idempotencyKey: `${REQUEST}:${AGENCY}:request`,
    });
    expect(second!.idempotencyKey).toBe(`${REQUEST}:a2:request`);
    for (const text of [
      "Dahab",
      "دهب",
      `/portal/custom-trips/${REQUEST}`,
      `/ar/portal/custom-trips/${REQUEST}`,
    ])
      expect(first!.email.text).toContain(text);
    expect(db.calls("custom_agency_emailed")[0]).toEqual({
      p_agency_id: AGENCY,
      p_request_ids: [REQUEST],
      p_result: "sent",
    });
    // Resend takes 2 requests a second.
    expect(pauses).toHaveLength(2);
    expect(Math.min(...pauses)).toBeGreaterThan(500);
  });

  it("asks again, slower, when it was too fast, so nobody waits for the next morning", async () => {
    queue("custom_agency_email_next", agency);
    sendEmail.mockRejectedValueOnce(new EmailSendError("resend 429", 429));
    expect(await emailRequest(REQUEST)).toBe(1);
    const [first, again] = mails();
    expect(again!.idempotencyKey).toBe(first!.idempotencyKey);
    expect(pauses[1]).toBeGreaterThan(pauses[0]!);
    expect(raiseAlert).not.toHaveBeenCalled();
  });

  it("skips an address the provider refuses, and still tells the others", async () => {
    queue("custom_agency_email_next", agency, { ...agency, agency_id: "a2", email: "b@x.example" });
    sendEmail.mockRejectedValueOnce(new EmailSendError("resend 422", 422));
    expect(await emailRequest(REQUEST)).toBe(1);
    expect(db.calls("custom_agency_emailed").map((call) => call.p_result)).toEqual([
      "refused",
      "sent",
    ]);
    expect(JSON.stringify(raiseAlert.mock.calls)).not.toContain("ops@nile.example");
  });

  it("asks with the day's cap only when Resend sends", async () => {
    queue("custom_agency_email_next");
    await emailRequest(REQUEST);
    sendsWithResend.mockReturnValue(false);
    await emailRequest(REQUEST);
    const [capped, local] = db.calls("custom_agency_email_next");
    expect(capped).toEqual({
      p_request_id: REQUEST,
      p_daily: platform.customTrips.emails.agenciesPerDay,
    });
    expect(Number(local!.p_daily)).toBeGreaterThan(10_000);
  });

  it.each([
    ["is down", new EmailSendError("resend 500", 500)],
    ["refuses the account", new EmailSendError("resend 403", 403)],
    ["cannot be reached", new EmailSendError("unreachable")],
    ["still says too fast", new EmailSendError("resend 429", 429)],
  ])(
    "ends the run while the provider %s, with an alert that names no address",
    async (_, error) => {
      queue("custom_agency_email_next", agency, agency);
      sendEmail.mockRejectedValue(error);
      expect(await emailRequest(REQUEST)).toBe(0);
      expect(db.calls("custom_agency_emailed")).toEqual([
        expect.objectContaining({ p_result: "failed" }),
      ]);
      expect(raiseAlert).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(raiseAlert.mock.calls)).not.toContain("ops@nile.example");
    },
  );

  it("never throws when the database does, and does nothing without an email provider", async () => {
    db.answerRpc("custom_agency_email_next", {
      data: null,
      error: { code: "XX000", message: "down" },
    });
    await expect(emailRequest(REQUEST)).resolves.toBe(0);
    expect(raiseAlert).toHaveBeenCalledTimes(1);
    emailStatus.mockReturnValue({ on: false });
    db.reset();
    expect(await emailRequest(REQUEST)).toBe(0);
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe("offers for the traveler (AC-23)", () => {
  it("says what is new and what changed in the request's language, and opens the only offer", async () => {
    queue("custom_offers_email_next", traveler({ locale: "ar" }));
    expect(await emailOffers(REQUEST)).toBe(1);
    const [mail] = mails();
    expect(mail).toMatchObject({ to: "mona@example.com", kind: "custom_offers" });
    expect(mail!.email.text).toContain("رحلات النيل");
    expect(mail!.email.text).toContain(`offer=${OFFER}`);
    expect(mail!.email.text).toContain("/ar/custom-trips");
    expect(db.calls("custom_offers_emailed")[0]).toEqual({
      p_request_id: REQUEST,
      p_offers: [{ id: OFFER, version: 1 }],
      p_result: "sent",
    });
  });

  it("has a new key for a new version, so a change is never taken for the same email", async () => {
    queue("custom_offers_email_next", traveler());
    await emailOffers(REQUEST);
    queue("custom_offers_email_next", traveler({ offers: [offer({ version: 2, changed: true })] }));
    await emailOffers(REQUEST);
    const [first, second] = mails();
    expect(first!.idempotencyKey).not.toBe(second!.idempotencyKey);
    expect(second!.email.subject).not.toBe(first!.email.subject);
  });

  it("tells the database when the provider refused, so the hour's job tries again", async () => {
    queue("custom_offers_email_next", traveler(), traveler());
    sendEmail.mockRejectedValueOnce(new Error("resend 500"));
    expect(await emailOffers(REQUEST)).toBe(0);
    expect(db.calls("custom_offers_emailed")).toEqual([
      expect.objectContaining({ p_result: "failed" }),
    ]);
  });

  it("goes on past an address that is refused and an offer that was just taken back", async () => {
    queue(
      "custom_offers_email_next",
      traveler(),
      traveler({ request_id: "r2", offers: null }),
      traveler({ request_id: "r3", email: "karim@example.com" }),
    );
    sendEmail.mockRejectedValueOnce(new EmailSendError("resend 422", 422));
    expect((await emailWhatIsDue()).travelers).toBe(1);
    expect(
      db.calls("custom_offers_emailed").map((call) => [call.p_request_id, call.p_result]),
    ).toEqual([
      [REQUEST, "refused"],
      ["r2", "failed"],
      ["r3", "sent"],
    ]);
  });
});

describe("the hourly job", () => {
  it("sends one summary per agency and what travelers are owed; one failing never stops the other", async () => {
    queue("custom_agency_email_next", { ...agency, requests: [brief, { ...brief, id: "r2" }] });
    queue("custom_offers_email_next", traveler());
    expect(await emailWhatIsDue()).toEqual({ agencies: 1, travelers: 1 });
    const [summary] = mails();
    expect(summary!.kind).toBe("custom_requests_summary");
    expect(summary!.idempotencyKey).toBe(
      `digest:${AGENCY}:${new Date().toISOString().slice(0, 10)}`,
    );
    expect(db.calls("custom_agency_emailed")[0]!.p_request_ids).toEqual([REQUEST, "r2"]);

    db.answerRpc("custom_agency_email_next", {
      data: null,
      error: { code: "XX000", message: "down" },
    });
    queue("custom_offers_email_next", traveler());
    expect(await emailWhatIsDue()).toEqual({ agencies: 0, travelers: 1 });
  });
});
