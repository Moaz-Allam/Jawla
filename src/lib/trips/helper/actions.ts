"use server";

import { z } from "zod";
import { platform } from "@/config/platform";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { aiReady, askForJson } from "@/lib/ai";
import { contactRuleText } from "@/lib/agencies/contact";
import { requireListingEditor } from "@/lib/auth/session";
import { consumeRateLimit } from "@/lib/bookings/rate-limit";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { tripIdSchema } from "@/lib/trips/schemas";
import { loadTripForm, loadTripOptions } from "@/lib/trips/standard/load";
import { helperRequests } from "./ask";
import { cleanReading } from "./clean";
import { HELPER_TEXT } from "./limits";
import { tripHelperFor } from "./settings";
import { withoutContacts } from "./text";
import { type Part, PARTS, type Reading } from "./types";

const inputSchema = z.strictObject({
  tripId: tripIdSchema,
  text: z.string().trim().min(HELPER_TEXT.min).max(HELPER_TEXT.max),
  /** Only the half that failed the first time. */
  only: z.enum(PARTS).optional(),
});

/**
 * Reads a pasted text and answers with proposals (spec 0038 AC-9 to AC-12). It saves nothing: the
 * chat puts them in the form, which saves as it always does. The text and the AI's words are never stored or logged.
 */
export async function readTripText(input: unknown): Promise<ActionResult<Reading>> {
  const guard = await requireListingEditor();
  if (!guard.ok) return guard;
  const admin = guard.staff.role === "admin";
  if (!tripHelperFor(admin ? "admin" : "agency")) return fail("helper_off");
  const parsed = inputSchema.safeParse(input);
  // One character can stand for eighteen, so the length counts again on the text as it will be read.
  if (!parsed.success || contactRuleText(parsed.data.text).length > HELPER_TEXT.max) {
    return fail("helper_text");
  }

  // Row level security: an agency's own session finds only its own trips.
  const [form, { options }] = await Promise.all([
    loadTripForm(guard.supabase, parsed.data.tripId),
    loadTripOptions(guard.supabase),
  ]);
  if (!form || (!admin && form.agencyId !== guard.staff.agency?.id)) return fail("not_found");
  if (form.status !== "draft") return fail("helper_live");
  if (!aiReady()) return fail("helper_off");

  const supabase = createAdminClient();
  const { agency, everyone } = platform.tripHelperLimit;
  const own = await consumeRateLimit(supabase, `trip-helper:${form.agencyId}`, agency);
  if (!own.ok) return fail("helper_limit");
  const all = await consumeRateLimit(supabase, "trip-helper:everyone", everyone);
  if (!all.ok) return fail("helper_used_up");

  const text = withoutContacts(parsed.data.text);
  const { only } = parsed.data;
  const requests = helperRequests(text, options, form.answers.destination);
  const replies = await Promise.all(
    PARTS.flatMap((part, index) =>
      only && only !== part
        ? []
        : [askForJson(requests[index]!).then((reply) => ({ part, reply }))],
    ),
  );
  const neurons = replies.reduce((sum, { reply }) => sum + (reply.ok ? reply.neurons : 0), 0);
  const failed = replies.filter(({ reply }) => !reply.ok);
  // One half is worth showing: the chat says the other is missing, and asks for the rest.
  if (failed.length === replies.length) {
    const usedUp = failed.some(({ reply }) => !reply.ok && reply.reason === "used_up");
    return fail(usedUp ? "helper_used_up" : "helper_failed");
  }
  const valueOf = (part: Part) => {
    const found = replies.find((item) => item.part === part);
    return found?.reply.ok ? found.reply.value : {};
  };
  const reading: Reading = {
    ...cleanReading(
      { answers: valueOf("answers"), plan: valueOf("plan") },
      text,
      options,
      form.answers,
    ),
    missed: failed[0]?.part ?? null,
  };
  logger.info("trip_helper.read", {
    tripId: form.id,
    found: reading.proposals.length,
    unclear: reading.unclear.length,
    missed: reading.missed,
    neurons,
  });
  return ok(reading);
}
