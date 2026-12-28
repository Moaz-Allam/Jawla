import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { type ActionResult, ok } from "@/lib/actions/result";
import { type DbErrorDetail, dbError } from "@/lib/db/errors";
import { removeMediaFiles } from "@/lib/media/server";
import { pingTripPagesById } from "@/lib/seo/indexnow-pages";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";
import { compose } from "./compose";
import { deriveFields } from "./derive";
import { type LoadedOptions, loadTripForm, loadTripOptions, type TripForm } from "./load";
import { photoState } from "./photos";
import { isComplete, withoutUnasked } from "./questions";
import { tripWords } from "./words";

// Turns finished answers into a live page (spec 0031): the server writes the sentences in both
// languages and puts them on the trip through `api.apply_trip_form`, which only the secret key may
// call. The callers have checked who is asking; the database checks that person again.

type Client = SupabaseClient<Database>;

export type PublishRefusal = { ok: false; code: string; detail?: DbErrorDetail };
export type PublishResult = ActionResult<{ slug: string }> | PublishRefusal;

/** Checks the answers and the photos once more, then writes the page and publishes it. */
export async function publishForm(
  supabase: Client,
  form: TripForm,
  { options, destinationIds }: LoadedOptions,
  userId: string,
): Promise<PublishResult> {
  const answers = withoutUnasked(form.answers, options);
  if (!isComplete(answers, options)) return { ok: false, code: "trip_form_incomplete" };
  if (!photoState(answers, form.media).approved) return { ok: false, code: "trip_photos_needed" };

  const [en, ar] = await Promise.all([tripWords("en"), tripWords("ar")]);
  const page = {
    en: compose(answers, options, "en", en),
    ar: compose(answers, options, "ar", ar),
  };
  const { destination_slug: destination, ...fields } = deriveFields(answers, options, page);
  const { data, error } = await createAdminClient()
    .schema("api")
    .rpc("apply_trip_form", {
      p_user_id: userId,
      p_trip_id: form.id,
      p_answers: answers as Json,
      p_page: page as Json,
      p_fields: { ...fields, destination_id: destinationIds.get(destination ?? "") } as Json,
      p_publish: true,
    });
  if (error) {
    const known = dbError(error);
    if (known) return { ok: false, ...known };
    throw new Error(`apply_trip_form failed (${error.code ?? "unknown"}).`);
  }

  await dropOldPhotos(supabase, form);
  await pingTripPagesById(supabase, { tripId: form.id });
  return ok({ slug: (data as { slug: string }).slug });
}

/** Photos from before the form fill no box, so the new page never shows them. */
async function dropOldPhotos(supabase: Client, form: TripForm): Promise<void> {
  const old = form.media.filter((item) => item.kind === "photo" && item.slot === null);
  if (old.length === 0) return;
  const { data, error } = await supabase
    .from("trip_media")
    .delete()
    .in(
      "id",
      old.map((item) => item.id),
    )
    .select("storage_path");
  if (error) throw new Error(`Removing old photos failed (${error.code ?? "unknown"}).`);
  await removeMediaFiles(
    supabase,
    data.map((row) => row.storage_path),
    { tripId: form.id },
  );
}

/**
 * After a photo passed: a trip whose agency already pressed Publish goes live by itself, in the name
 * of the person who sent it. Null when the trip is not waiting or still lacks something.
 */
export async function publishIfReady(
  supabase: Client,
  tripId: string,
): Promise<PublishResult | null> {
  const form = await loadTripForm(supabase, tripId);
  if (!form?.submittedAt || !form.submittedBy) return null;
  const loaded = await loadTripOptions(supabase);
  if (!photoState(withoutUnasked(form.answers, loaded.options), form.media).approved) return null;
  return publishForm(supabase, form, loaded, form.submittedBy);
}
