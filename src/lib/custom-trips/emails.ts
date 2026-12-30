import "server-only";
import { createHash } from "node:crypto";
import { platform } from "@/config/platform";
import {
  type CustomRequestBrief,
  customOffersEmail,
  customRequestEmail,
  customRequestsSummaryEmail,
  EmailSendError,
  emailStatus,
  type RenderedEmail,
  sendEmail,
  sendsWithResend,
} from "@/lib/email";
import { raiseAlert } from "@/lib/observability/alerts";
import { appOrigin, localePath } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { GROUP_TYPES } from "./groups";
import { offersPath } from "./paths";
import { namesIn } from "./queries";

// The emails of custom trips (spec 0033 AC-22, AC-23), after a request or an offer was sent and from the
// hourly job. The database says who is next and counts the day's caps; a row is marked only after the email
// was accepted, so what fails here is asked for again: an agency in the next morning's summary, a traveler
// within the hour. A provider that fails ends the run, so it is not asked again and again; an address it
// refuses is skipped, so one bad address never holds back the others. Never throws, and never logs an
// address or what somebody typed.

/** Resend's free plan sets the caps; the local outbox has no such limit. */
const NO_LIMIT = 1_000_000;
/** The most one run sends to travelers; the caps are lower, so this only bounds the local outbox. */
const PER_RUN = 50;
/** Resend takes 2 requests a second: a run keeps this distance, and asks again when it was still too fast. */
const PACE_MS = 600;
const TRIES = 3;
/** The answers of Resend that are about this one email or address, not about the account or the service. */
const REFUSED = [400, 422];

/** How one email went: `refused` for good, or `failed` for now. */
type SendOutcome = "sent" | "refused" | "failed";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Supabase = ReturnType<typeof createAdminClient>;
const db = (supabase: Supabase) => supabase.schema("api");

const link = (path: string) => ({
  en: `${appOrigin()}${localePath("en", path)}`,
  ar: `${appOrigin()}${localePath("ar", path)}`,
});

type JsonBrief = {
  id: string;
  trip_date: string;
  flexible: boolean;
  nights: number;
  group_type: string;
  adults: number;
  child_ages: number[];
  places: unknown;
  activities: unknown;
  own_count: number;
  closes_at: string;
};

const bothNames = (value: unknown) => {
  const arabic = namesIn(value, "ar");
  return namesIn(value, "en").map(({ name }, index) => ({ en: name, ar: arabic[index]!.name }));
};

function briefOf(row: JsonBrief): CustomRequestBrief {
  return {
    tripDate: row.trip_date,
    flexible: row.flexible,
    nights: row.nights,
    groupType: GROUP_TYPES.find((type) => type === row.group_type) ?? "friends",
    adults: row.adults,
    childAges: row.child_ages,
    places: bothNames(row.places),
    activities: bothNames(row.activities),
    ownCount: row.own_count,
    closesAt: row.closes_at,
    url: link(`/portal/custom-trips/${row.id}`),
  };
}

function check(error: { code?: string } | null, name: string): void {
  if (error) throw new Error(`${name} failed (${error.code ?? "unknown"}).`);
}

/** Sends one email of a run; what goes wrong is an alert, not an error for the caller. */
async function deliver(input: {
  to: string;
  email: RenderedEmail;
  idempotencyKey: string;
  kind: string;
}): Promise<SendOutcome> {
  for (let attempt = 1; ; attempt++) {
    if (sendsWithResend()) await pause(PACE_MS * attempt);
    try {
      return (await sendEmail(input)).status === "sent" ? "sent" : "failed";
    } catch (error) {
      const status = error instanceof EmailSendError ? error.status : null;
      if (status === 429 && attempt < TRIES) continue;
      raiseAlert("Custom trip email failed", { kind: input.kind, error: message(error) });
      return status !== null && REFUSED.includes(status) ? "refused" : "failed";
    }
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : "unknown");

/** A new request to its agencies at once, or (null) the summaries of what is left from earlier days. */
async function emailAgencies(requestId: string | null): Promise<number> {
  if (!emailStatus().on) return 0;
  const supabase = createAdminClient();
  const cap = sendsWithResend() ? platform.customTrips.emails.agenciesPerDay : NO_LIMIT;
  const today = new Date().toISOString().slice(0, 10);
  let sent = 0;
  while (true) {
    const { data, error } = await db(supabase).rpc("custom_agency_email_next", {
      p_request_id: requestId as string,
      p_daily: cap,
    });
    check(error, "custom_agency_email_next");
    const next = data?.[0];
    if (!next) return sent;
    const rows = next.requests as unknown as JsonBrief[];
    const briefs = rows.map(briefOf);
    const [first] = briefs;
    const result = await deliver({
      to: next.email,
      email:
        requestId && first
          ? customRequestEmail(first)
          : customRequestsSummaryEmail({
              requests: briefs,
              portalUrl: link("/portal/custom-trips"),
            }),
      idempotencyKey: requestId
        ? `${requestId}:${next.agency_id}:request`
        : `digest:${next.agency_id}:${today}`,
      kind: requestId ? "custom_request" : "custom_requests_summary",
    });
    const marked = await db(supabase).rpc("custom_agency_emailed", {
      p_agency_id: next.agency_id,
      p_request_ids: rows.map((row) => row.id),
      p_result: result,
    });
    check(marked.error, "custom_agency_emailed");
    if (result === "failed") return sent;
    if (result === "sent") sent++;
  }
}

type JsonOffer = {
  id: string;
  version: number;
  changed: boolean;
  agency: { name: string; name_ar: string | null };
  total_piasters: number;
  date: string;
};

/** New and changed offers to their traveler: of one request, or (null) of every one that is due. */
async function emailTravelers(requestId: string | null): Promise<number> {
  if (!emailStatus().on) return 0;
  const supabase = createAdminClient();
  const cap = sendsWithResend() ? platform.customTrips.emails.travelersPerDay : NO_LIMIT;
  let sent = 0;
  for (let turn = 0; turn < PER_RUN; turn++) {
    const { data, error } = await db(supabase).rpc("custom_offers_email_next", {
      p_request_id: requestId as string,
      p_daily: cap,
    });
    check(error, "custom_offers_email_next");
    const next = data?.[0];
    if (!next) return sent;
    const locale = next.locale === "ar" ? "ar" : "en";
    // Null when the offer was taken back between the two reads: nothing to say, the next traveler's turn.
    const offers = (next.offers ?? []) as unknown as JsonOffer[];
    if (offers.length === 0) {
      const freed = await db(supabase).rpc("custom_offers_emailed", {
        p_request_id: next.request_id,
        p_offers: [],
        p_result: "failed",
      });
      check(freed.error, "custom_offers_emailed");
      continue;
    }
    const [only, ...others] = offers;
    const versions = offers.map(({ id, version }) => ({ id, version }));
    const result = await deliver({
      to: next.email,
      email: customOffersEmail({
        locale,
        offers: offers.map((offer) => ({
          agencyName: (locale === "ar" ? offer.agency.name_ar : null) ?? offer.agency.name,
          changed: offer.changed,
          totalPiasters: offer.total_piasters,
          date: offer.date,
        })),
        url: link(offersPath({ sort: "newest", offer: others.length === 0 ? only?.id : null }))[
          locale
        ],
      }),
      idempotencyKey: `${next.request_id}:offers:${createHash("sha256")
        .update(JSON.stringify(versions))
        .digest("hex")
        .slice(0, 16)}`,
      kind: "custom_offers",
    });
    const marked = await db(supabase).rpc("custom_offers_emailed", {
      p_request_id: next.request_id,
      p_offers: versions,
      p_result: result,
    });
    check(marked.error, "custom_offers_emailed");
    if (result === "failed") return sent;
    if (result === "sent") sent++;
  }
  return sent;
}

async function quietly(kind: string, send: () => Promise<number>): Promise<number> {
  try {
    return await send();
  } catch (error) {
    raiseAlert("Custom trip emails could not be sent", { kind, error: message(error) });
    return 0;
  }
}

/** AC-22: right after a request was sent. */
export const emailRequest = (requestId: string) =>
  quietly("custom_request", () => emailAgencies(requestId));

/** AC-23: right after an offer was sent or changed; within 3 hours of the last email nothing goes out. */
export const emailOffers = (requestId: string) =>
  quietly("custom_offers", () => emailTravelers(requestId));

/** The hourly job: summaries from 08:00 Egypt time, and the travelers whose 3 hours are over. */
export async function emailWhatIsDue(): Promise<{ agencies: number; travelers: number }> {
  return {
    agencies: await quietly("custom_requests_summary", () => emailAgencies(null)),
    travelers: await quietly("custom_offers", () => emailTravelers(null)),
  };
}
