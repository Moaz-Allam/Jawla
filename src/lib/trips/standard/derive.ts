import { slugify } from "@/lib/admin/schemas";
import type { Answers } from "./answers";
import type { StandardPage } from "./compose";
import type { TripOptions } from "./lists";
import { gearNeeded, hasVehicle, tripMinutes } from "./questions";

// The trip's older columns, filled from the form (spec 0031): cards, search, comparison, checkout,
// emails, and structured data keep reading them. `api.apply_trip_form` accepts only these keys.

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
const piasters = (egp: number) => egp * 100;

type Included = "included" | "not_included" | null;

export function deriveFields(
  answers: Answers,
  options: TripOptions,
  pages: { en: StandardPage; ar: StandardPage },
) {
  const a = answers;
  const { en, ar } = pages;
  const overnight = a.length === "overnight";
  const total = overnight ? null : tripMinutes(a);
  const stops = a.stops ?? [];
  const place = (code: string) => options.places.find((item) => item.code === code)?.label ?? code;
  const activity = (code: string) => options.activities.find((item) => item.code === code);
  const point = options.meetingPoints.find((item) => item.code === a.meetingPoint);
  const gear = gearNeeded(a, options);
  const childPays = a.children === "less" && a.childPrice !== undefined;

  const tickets = stops.map((stop) => stop.ticket);
  const entry: Included = tickets.includes("extra")
    ? tickets.includes("included")
      ? null
      : "not_included"
    : tickets.includes("included")
      ? "included"
      : null;
  const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const cost = (label: string, egp: number | undefined, mandatory: boolean) => ({
    label: clip(label, 100),
    ...(egp === undefined ? {} : { amount_piasters: piasters(egp) }),
    // A ticket the plan needs is a cost nobody can skip, so every price shows it up front (rule 2).
    mandatory: mandatory && egp !== undefined,
    per: "person" as const,
  });

  const describe = (page: StandardPage) =>
    clip(
      [
        page.summary ?? "",
        ...page.plan.map((step) => `${step.title}: ${step.text}`),
        [page.people ? `${page.people}.` : "", page.running ?? ""].filter(Boolean).join(" "),
      ]
        .filter(Boolean)
        .join("\n\n"),
      5000,
    );

  return {
    slug: slugify(en.title).slice(0, 56).replace(/-+$/, ""),
    destination_slug: a.destination ?? null,
    title: en.title,
    title_ar: ar.title,
    summary: en.summary,
    summary_ar: ar.summary,
    description: describe(en),
    description_ar: describe(ar),
    price_per_person_piasters: a.price === undefined ? null : piasters(a.price),
    child_price_per_person_piasters: childPays ? piasters(a.childPrice!) : null,
    child_max_age: childPays ? (a.childMaxAge ?? null) : null,
    duration_hours: total === null ? null : Math.max(0.5, Math.round(total / 30) / 2),
    duration_days: overnight ? (a.nights ?? 0) + 1 : null,
    duration_nights: overnight ? (a.nights ?? null) : null,
    incl_transport: (hasVehicle(a) ? "included" : "not_included") as Included,
    incl_guide: ((a.languages ?? []).length > 0 ? "included" : null) as Included,
    incl_meals: (a.meals?.some((meal) => meal.cost === "included")
      ? "included"
      : "not_included") as Included,
    incl_accommodation: (overnight ? "included" : null) as Included,
    incl_equipment: (gear.length === 0
      ? null
      : a.gear === "included"
        ? "included"
        : "not_included") as Included,
    incl_entry_tickets: entry,
    itinerary: en.plan.map((step) => ({
      title: clip(step.title, 100),
      details: clip(step.text, 500),
      ...(step.time ? { time: step.time } : {}),
      ...(step.day === null ? {} : { day: step.day }),
    })),
    extra_costs: [
      ...stops
        .filter((stop) => stop.ticket === "extra")
        .map((stop) => cost(`Entry ticket for ${place(stop.place)}`, stop.ticketEgp, true)),
      ...(a.gear === "extra"
        ? gear.map((item) => cost(upper(`${item.gear}, rented on the day`), a.gearEgp, false))
        : []),
      ...stops.flatMap((stop) =>
        stop.doing
          .filter((item) => item.cost === "extra")
          .map((item) =>
            cost(
              upper(`${activity(item.id)?.noun ?? item.id} at ${place(stop.place)}`),
              item.egp,
              false,
            ),
          ),
      ),
    ],
    pickup_area: en.meeting,
    departure_location: en.from,
    transport_to_destination: en.transport,
    meeting_point_map_url: a.join === "meeting" ? (point?.mapUrl ?? null) : null,
    audience: [...(a.audience ?? [])],
    min_age: a.minAge ? a.minAge : null,
  };
}

export type DerivedFields = ReturnType<typeof deriveFields>;
