"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { type ActionResult, fail, ok } from "@/lib/actions/result";
import { requireStaff } from "@/lib/auth/session";
import { platform } from "@/config/platform";
import { redirect } from "@/i18n/navigation";
import { type DbError, type DbErrorDetail, dbError } from "@/lib/db/errors";
import {
  confirmUploads,
  removeCustomOfferFiles,
  removeMediaFiles,
  removeStaleUploads,
  reserveUploads,
} from "@/lib/media/server";
import type { PreparedUpload } from "@/lib/media/types";
import { logger } from "@/lib/observability/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { moveInOrder } from "@/lib/trips/content";
import { MEDIA_RULES } from "@/lib/trips/schemas";
import { offerAnswersSchema } from "@/lib/trips/standard/answers";
import { compose } from "@/lib/trips/standard/compose";
import { deriveFields } from "@/lib/trips/standard/derive";
import { loadTripOptions } from "@/lib/trips/standard/load";
import { isComplete, offered, withoutUnasked } from "@/lib/trips/standard/questions";
import { tripWords } from "@/lib/trips/standard/words";
import { emailOffers } from "./emails";
import { offerAnswers, offerRules } from "./offer-rules";
import { loadAgencyRequest } from "./queries";

// The agency's side of an offer (spec 0033 AC-8 to AC-11). Drafts, photos, and taking an offer back run in
// the agency's OWN session: the `api` functions find the offer by the caller and audit in the same
// transaction (rule 7). Only sending goes through the secret key, after the server wrote the page from
// the saved answers; `api.apply_custom_offer` checks the login, the request, and the rules again.

type Refusal = { ok: false; code: string; detail?: DbErrorDetail };

const LIMITS = platform.customTrips.offerPhotos;
const requestId = z.uuid();
const draftVersion = z.int().min(1);

/** Codes whose usual words are about a public trip. */
const OFFER_CODES: Record<string, string> = {
  trip_form_incomplete: "offer_incomplete",
  media_limit: "offer_photos_full",
  date_out_of_range: "offer_date_gone",
};

function refusal(error: DbError, operation: string): Refusal {
  const known = dbError(error);
  if (known) return { ok: false, ...known, code: OFFER_CODES[known.code] ?? known.code };
  throw new Error(`${operation} failed (${error.code ?? "unknown"}).`);
}

function revalidatePortal() {
  revalidatePath("/portal", "layout");
}

/** AC-23: a photo change on a sent offer is a change like any other; a draft is nobody's business yet. */
function tellTraveler(offer: { sent: boolean }, id: string) {
  if (offer.sent) after(() => emailOffers(id));
}

const saveSchema = z.strictObject({
  requestId,
  answers: offerAnswersSchema,
  version: draftVersion.nullable(),
});

/** Saves the form as it is; the first save starts the offer. */
export async function saveOfferDraft(
  input: unknown,
): Promise<ActionResult<{ version: number }> | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { answers, version } = parsed.data;
  const { data, error } = await guard.supabase.schema("api").rpc("save_custom_offer_draft", {
    p_request_id: parsed.data.requestId,
    p_answers: answers as Json,
    ...(version === null ? {} : { p_draft_version: version }),
  });
  if (error) return refusal(error, "saveOfferDraft");
  const saved = data?.[0];
  if (!saved) throw new Error("saveOfferDraft returned no offer.");
  return ok({ version: saved.draft_version });
}

const sendSchema = z.strictObject({ requestId, version: draftVersion });

/** Sends the saved answers, or changes the offer that was sent. The server writes both languages. */
export async function sendOffer(input: unknown): Promise<ActionResult | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const [found, { options: all }, en, ar] = await Promise.all([
    loadAgencyRequest(parsed.data.requestId, "en"),
    loadTripOptions(guard.supabase),
    tripWords("en"),
    tripWords("ar"),
  ]);
  if (!found?.offer) return fail("request_closed");
  const { request, offer } = found;
  if (offer.draftVersion !== parsed.data.version) return fail("draft_changed");

  const options = { ...offered(all, offer.live), offer: offerRules(request) };
  const answers = withoutUnasked(offerAnswers(request, offer.draft), options);
  if (!isComplete(answers, options)) return fail("offer_incomplete");
  if (offer.photos.length < LIMITS.min) return fail("photos_needed");

  const page = {
    en: compose(answers, options, "en", en),
    ar: compose(answers, options, "ar", ar),
  };
  const fields = deriveFields(answers, options, page, { en, ar });
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("apply_custom_offer", {
      p_user_id: guard.staff.userId,
      p_offer_id: offer.id,
      p_answers: answers as Json,
      p_page: page as Json,
      p_fields: fields as Json,
      p_draft_version: offer.draftVersion,
    });
  if (error) {
    const refused = refusal(error, "sendOffer");
    // The refusal names the night the clock changes.
    return refused.code === "invalid_local_time" && answers.date
      ? { ...refused, detail: { ...refused.detail, date: answers.date } }
      : refused;
  }
  logger.info("custom_offer.sent", { offerId: offer.id, version: data });
  after(() => emailOffers(parsed.data.requestId));
  revalidatePortal();
  return ok(undefined);
}

/** Takes the offer back with its text and photos. */
export async function withdrawOffer(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const id = z.uuid().safeParse(formData.get("offerId"));
  if (!id.success) return fail("not_found");
  const { error } = await guard.supabase
    .schema("api")
    .rpc("withdraw_custom_offer", { p_offer_id: id.data });
  if (error) return refusal(error, "withdrawOffer");
  logger.info("custom_offer.withdrawn", { offerId: id.data });
  after(removeCustomOfferFiles);
  revalidatePortal();
  // To the list, not back to the form: its answers belong to an offer that is gone.
  return redirect({
    href: "/portal/custom-trips",
    locale: formData.get("locale") === "ar" ? "ar" : "en",
  });
}

// ------------------------------------------------------------------------------ photos

const prepareSchema = z.strictObject({
  requestId,
  byteSize: z.int().min(1).max(MEDIA_RULES.photo.maxBytes),
});

/** A signed upload into the offer's own folder, after the same limits the database checks. */
export async function prepareOfferPhoto(
  input: unknown,
): Promise<ActionResult<PreparedUpload> | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) return fail("too_large");
  const found = await loadAgencyRequest(parsed.data.requestId, "en");
  if (!found?.offer) return fail("request_closed");
  const { offer } = found;
  if (offer.photos.length >= LIMITS.max) return fail("offer_photos_full");
  await removeStaleUploads(guard.supabase);
  const reserved = await reserveUploads(
    guard.supabase,
    [
      {
        path: `trips/${offer.id}/${crypto.randomUUID()}.jpg`,
        contentType: MEDIA_RULES.photo.contentType,
        byteSize: parsed.data.byteSize,
      },
    ],
    { offerId: offer.id },
  );
  if (!reserved.ok) return reserved;
  const [file] = reserved.data;
  if (!file) throw new Error("prepareOfferPhoto reserved no file.");
  return ok({ file, poster: null });
}

const pixels = z.int().min(1).max(20_000);
const addSchema = z.strictObject({
  requestId,
  path: z.string().max(120),
  width: pixels,
  height: pixels,
});

/** Records the uploaded photo once storage confirms it; a refused one is removed again. */
export async function addOfferPhoto(
  input: unknown,
): Promise<ActionResult<{ id: string }> | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { path, width, height } = parsed.data;
  const found = await loadAgencyRequest(parsed.data.requestId, "en");
  if (!found?.offer) return fail("request_closed");
  const { offer } = found;
  // Only this offer's files are looked up in storage.
  if (!path.startsWith(`trips/${offer.id}/`)) return fail("upload_missing");
  await confirmUploads([path], { offerId: offer.id });
  const { error } = await guard.supabase.schema("api").rpc("add_custom_offer_photo", {
    p_offer_id: offer.id,
    p_path: path,
    p_width: width,
    p_height: height,
  });
  if (error) {
    await removeMediaFiles(guard.supabase, [path], { offerId: offer.id });
    return refusal(error, "addOfferPhoto");
  }
  tellTraveler(offer, parsed.data.requestId);
  revalidatePortal();
  return ok({ id: offer.id });
}

const photoSchema = z.strictObject({ requestId, photoId: z.uuid() });

export async function removeOfferPhoto(input: unknown): Promise<ActionResult | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = photoSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const found = await loadAgencyRequest(parsed.data.requestId, "en");
  if (!found?.offer) return fail("request_closed");
  const { error } = await guard.supabase.schema("api").rpc("remove_custom_offer_photo", {
    p_offer_id: found.offer.id,
    p_photo_id: parsed.data.photoId,
  });
  if (error) return refusal(error, "removeOfferPhoto");
  tellTraveler(found.offer, parsed.data.requestId);
  after(removeCustomOfferFiles);
  revalidatePortal();
  return ok(undefined);
}

const moveSchema = photoSchema.extend({ direction: z.enum(["up", "down"]) });

/** One place earlier or later; the first photo is the card's. */
export async function moveOfferPhoto(input: unknown): Promise<ActionResult | Refusal> {
  const guard = await requireStaff({ role: "agency" });
  if (!guard.ok) return guard;
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const found = await loadAgencyRequest(parsed.data.requestId, "en");
  if (!found?.offer) return fail("request_closed");
  const order = found.offer.photos.map((photo) => photo.id);
  const { error } = await guard.supabase.schema("api").rpc("order_custom_offer_photos", {
    p_offer_id: found.offer.id,
    p_photo_ids: moveInOrder(order, parsed.data.photoId, parsed.data.direction),
  });
  if (error) return refusal(error, "moveOfferPhoto");
  tellTraveler(found.offer, parsed.data.requestId);
  revalidatePortal();
  return ok(undefined);
}
