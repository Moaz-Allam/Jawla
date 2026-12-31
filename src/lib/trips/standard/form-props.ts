import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TripFormProps } from "@/components/trip-form/trip-form";
import type { AppLocale } from "@/i18n/routing";
import { cairoParts } from "@/lib/departures/time";
import { tripHelperFor } from "@/lib/trips/helper/settings";
import type { Database } from "@/lib/supabase/database.types";
import type { Answers } from "./answers";
import type { TripOptions } from "./lists";
import { loadTripForm, loadTripOptions, type TripForm } from "./load";
import { offered } from "./questions";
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
      options: offered(options, form.live),
      answers: form.answers,
      version: form.version,
      live: form.live,
      published: form.status === "published",
      firstPublished: form.status !== "draft",
      standard: form.standard,
      waiting: form.submittedAt !== null,
      heldBack: form.heldBack,
      hiddenByAdmin: form.hiddenByAdmin,
      media: form.media,
      // Spec 0038: only on a trip that was never live, and only while the switch lets this login see it.
      helper: form.status === "draft" && tripHelperFor(viewer),
      viewer,
    },
  };
}

/** What the live answers fix for every date: when it leaves and the most seats it can have. */
export function standardDates(live: Answers | null): { time: string; maxSeats: number } | null {
  return live?.start && live.groupMax ? { time: live.start, maxSeats: live.groupMax } : null;
}

/** When the dates still to come leave (Egypt time), each time once. */
export function comingTimes(
  departures: readonly { status: string; departed: boolean; departsAt: string }[],
): string[] {
  const coming = departures.filter((item) => item.status === "scheduled" && !item.departed);
  return [...new Set(coming.map((item) => cairoParts(item.departsAt).time))].sort();
}

/** Destinations a trip can start from: the form has at least one place for them. */
export function openDestinations(options: TripOptions): TripOptions["destinations"] {
  return options.destinations.filter((item) =>
    options.places.some((place) => place.destination === item.slug && !place.off),
  );
}
