import { beforeEach, describe, expect, it, vi } from "vitest";

// Spec 0022 AC-5: the one review request email per completed booking. Sent in the booking's
// language under `<booking id>:review_request` to the booking link (opening at the review card),
// marked only after the provider accepted it, never marked while email is off, and a failure is
// retried the next run. The cron route answers only the bearer.

vi.mock("@/lib/observability/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

type SendResult = { status: "sent" } | { status: "skipped"; reason: string };
const sendEmail = vi.fn(async (input: unknown): Promise<SendResult> => {
  void input;
  return { status: "sent" };
});
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendEmail,
}));

const DUE = [
  {
    booking_id: "b0000000-0000-4000-8000-000000000001",
    reference: "BK-7KQ2MX",
    locale: "ar",
    lead_email: "mona@example.com",
    token_version: 1,
    trip_title: "Luxor day trip",
    trip_title_ar: "رحلة الأقصر",
  },
  {
    booking_id: "b0000000-0000-4000-8000-000000000002",
    reference: "BK-8KQ2MX",
    locale: "en",
    lead_email: "omar@example.com",
    token_version: 2,
    trip_title: "Siwa <b>escape</b>",
    trip_title_ar: null,
  },
];
let due: unknown[] = DUE;
const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
  void args;
  if (name === "due_review_requests") return { data: due, error: null };
  return { data: true, error: null };
});
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ schema: () => ({ rpc }) }),
}));

const { runReviewRequests } = await import("./requests");

type Sent = {
  to: string;
  idempotencyKey: string;
  kind: string;
  email: { subject: string; text: string };
};
const sent = () => sendEmail.mock.calls.map(([input]) => input as Sent);
const marked = () =>
  rpc.mock.calls.filter(([name]) => name === "mark_review_request_sent").map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  due = DUE;
});

describe("runReviewRequests", () => {
  it("emails each due booking in its language, to its booking link at the review card, then marks it", async () => {
    expect(await runReviewRequests()).toEqual({ sent: 2, failed: 0, skipped: false });
    expect(rpc).toHaveBeenCalledWith("due_review_requests", { p_limit: 50 });
    const [arabic, english] = sent() as [Sent, Sent];
    const [first, second] = DUE as [(typeof DUE)[number], (typeof DUE)[number]];
    expect(arabic.to).toBe("mona@example.com");
    expect(arabic.kind).toBe("review_request");
    expect(arabic.idempotencyKey).toBe(`${first.booking_id}:review_request`);
    expect(arabic.email.subject).toBe("كيف كانت رحلة الأقصر؟");
    expect(arabic.email.text).toMatch(/\/ar\/bookings\/BK-7KQ2MX\/open\?token=[^#\s]+#review/);
    expect(english.email.subject).toBe("How was Siwa <b>escape</b>?");
    expect(english.email.text).toMatch(/\/bookings\/BK-8KQ2MX\/open\?token=[^#\s]+#review/);
    expect(marked()).toEqual([
      { p_booking_id: first.booking_id },
      { p_booking_id: second.booking_id },
    ]);
  });

  it("marks nothing and stops while email is off, so every booking is asked once it is on", async () => {
    sendEmail.mockResolvedValueOnce({ status: "skipped", reason: "missing settings" });
    expect(await runReviewRequests()).toEqual({ sent: 0, failed: 0, skipped: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(marked()).toEqual([]);
  });

  it("leaves a failed send unmarked for the next run and goes on with the others", async () => {
    sendEmail.mockRejectedValueOnce(new Error("resend 500"));
    expect(await runReviewRequests()).toEqual({ sent: 1, failed: 1, skipped: false });
    expect(marked()).toEqual([{ p_booking_id: DUE[1]!.booking_id }]);
  });

  it("sends nothing when nothing is due (reviews off, or all asked)", async () => {
    due = [];
    expect(await runReviewRequests()).toEqual({ sent: 0, failed: 0, skipped: false });
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("POST /api/cron/review-requests", () => {
  it("answers 401 without the bearer and runs nothing", async () => {
    vi.stubEnv("CRON_SECRET", "a-cron-secret-of-enough-length");
    const { POST } = await import("@/app/api/cron/review-requests/route");
    for (const authorization of [
      null,
      "Bearer wrong-secret-of-enough-len",
      "a-cron-secret-of-enough-length",
    ]) {
      const response = await POST(
        new Request("https://leal.world/api/cron/review-requests", {
          method: "POST",
          headers: authorization ? { authorization } : {},
        }),
      );
      expect(response.status).toBe(401);
    }
    expect(rpc).not.toHaveBeenCalled();
  });

  it("runs once with the bearer and returns the summary, never cached", async () => {
    vi.stubEnv("CRON_SECRET", "a-cron-secret-of-enough-length");
    const { POST } = await import("@/app/api/cron/review-requests/route");
    const response = await POST(
      new Request("https://leal.world/api/cron/review-requests", {
        method: "POST",
        headers: { authorization: "Bearer a-cron-secret-of-enough-length" },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ sent: 2, failed: 0, skipped: false });
  });
});
