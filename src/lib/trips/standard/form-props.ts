import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TripFormProps } from "@/components/trip-form/trip-form";
import type { AppLocale } from "@/i18n/routing";
import type { Database } from "@/lib/supabase/database.types";
import type { Answers } from "./answers";
import { loadTripForm, loadTripOptions, type TripForm } from "./load";
import { tripFormMessages } from "./words";

/** Everything the trip form needs for one trip, or null when this login cannot see it (spec 0031). */
export async function tripFormProps(
  supabase: SupabaseClient<Database>,
  tripId: string,
  viewer: TripFormProps["viewer"],
  locale: AppLocale,
): Promise<{ form: TripForm; props: TripFormProps } | null> {
  const [form, { options }, messages] = await Promise.all([
    loadTripForm(supabase, tripId),
    loadTripOptions(supabase),
    tripFormMessages(locale),
  ]);
  if (!form) return null;
  return {
    form,
    props: {
      tripId: form.id,
      messages,
      options,
      answers: form.answers,
      version: form.version,
      live: form.live,
      published: form.status === "published",
      firstPublished: form.status !== "draft",
      standard: form.standard,
      waiting: form.submittedAt !== null,
      hiddenByAdmin: form.hiddenByAdmin,
      media: form.media,
      viewer,
    },
  };
}

/** What the live answers fix for every date: when it leaves and the most seats it can have. */
export function standardDates(live: Answers | null): { time: string; maxSeats: number } | null {
  return live?.start && live.groupMax ? { time: live.start, maxSeats: live.groupMax } : null;
}
