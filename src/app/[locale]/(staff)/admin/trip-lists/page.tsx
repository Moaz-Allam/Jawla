import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatusBadge } from "@/components/ui/status-badge";
import { Link } from "@/i18n/navigation";
import { formatCairo } from "@/lib/admin/audit-format";
import { requireStaffPage } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listDestinations } from "@/lib/trips/queries";
import { BRING, CITIES } from "@/lib/trips/standard/lists";
import {
  type OptionItem,
  openOptionRequests,
  optionItems,
} from "@/lib/trips/standard/review-queries";
import { tripWords } from "@/lib/trips/standard/words";
import { type OptionChoices, OptionForm, OptionSwitch, RequestAnswer } from "./option-form";

type Props = { searchParams: Promise<{ kind?: string | string[] }> };

const KINDS = ["place", "activity", "meeting_point"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: "en", namespace: "admin.tripLists" });
  return { title: t("metaTitle") };
}

const tab =
  "inline-flex min-h-11 items-center rounded-pill px-4 text-small font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

// Spec 0031: the places, activities, and meeting points agencies pick from, with the words the trip
// page is written from in both languages, and what agencies asked to have added.
export default async function AdminTripListsPage({ searchParams }: Props) {
  setRequestLocale("en");
  await requireStaffPage("admin", "en");
  const asked = (await searchParams).kind;
  const kind: OptionItem["kind"] = KINDS.find((item) => item === asked) ?? "place";
  const supabase = await createClient();
  const [items, activities, destinations, requests, t, w] = await Promise.all([
    optionItems(supabase, kind),
    optionItems(supabase, "activity"),
    listDestinations(supabase),
    openOptionRequests(supabase),
    getTranslations({ locale: "en", namespace: "admin.tripLists" }),
    tripWords("en"),
  ]);
  const choices: OptionChoices = {
    destinations: destinations.map((item) => ({ value: item.id, label: item.name })),
    cities: CITIES.map((city) => ({ value: city, label: w(`lists.cities.${city}`) })),
    activities: activities
      .filter((item) => item.active)
      .map((item) => ({ value: item.code, label: item.label })),
    bring: BRING.map((item) => ({ value: item, label: w(`lists.bring.${item}.label`) })),
  };
  const where = (item: OptionItem) =>
    item.kind === "place"
      ? destinations.find((destination) => destination.id === item.destinationId)?.name
      : item.city
        ? w(`lists.cities.${item.city}`)
        : null;
  const card = "rounded-card bg-surface p-5 shadow-card md:p-6";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-h1 font-bold text-primary md:text-h1-lg">{t("title")}</h1>
        <p className="mt-1 max-w-2xl text-body text-ink-muted">{t("intro")}</p>
      </div>

      {requests.length > 0 && (
        <section aria-labelledby="list-requests" className={card}>
          <h2 id="list-requests" className="text-h2 font-bold text-ink md:text-h2-lg">
            {t("requestsTitle")}
          </h2>
          <p className="mt-1 max-w-2xl text-small text-ink-muted">{t("requestsIntro")}</p>
          <ul className="mt-3 divide-y divide-ink-muted/15">
            {requests.map((request) => (
              <li
                key={request.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div>
                  <p className="text-body font-semibold text-ink" dir="auto">
                    {request.name}
                  </p>
                  <p className="text-small text-ink-muted">
                    {t(`one.${request.kind}`)} · {request.agencyName} ·{" "}
                    {formatCairo(request.createdAt)}
                    {request.trip && (
                      <>
                        {" · "}
                        <Link
                          href={`/admin/trips/${request.trip.id}`}
                          className="text-primary underline underline-offset-4"
                        >
                          {request.trip.title}
                        </Link>
                      </>
                    )}
                  </p>
                </div>
                <RequestAnswer id={request.id} name={request.name} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label={t("kindsLabel")}>
        <ul className="flex flex-wrap gap-2">
          {KINDS.map((item) => (
            <li key={item}>
              <Link
                href={`/admin/trip-lists?kind=${item}`}
                aria-current={kind === item ? "page" : undefined}
                className={`${tab} ${kind === item ? "bg-primary text-surface" : "bg-surface text-ink hover:text-primary"}`}
              >
                {t(`kinds.${item}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="list-add" className={card}>
        <h2 id="list-add" className="mb-4 text-h2 font-bold text-ink md:text-h2-lg">
          {t(`addTitle.${kind}`)}
        </h2>
        <OptionForm key={kind} kind={kind} choices={choices} />
      </section>

      <section aria-labelledby="list-items" className={card}>
        <h2 id="list-items" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t(`kinds.${kind}`)}
        </h2>
        <p className="mt-1 max-w-2xl text-small text-ink-muted">{t("editNote")}</p>
        <ul className="mt-3 divide-y divide-ink-muted/15">
          {items.map((item) => (
            <li key={item.id} className="py-2">
              <details>
                <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-control text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                  <span className="font-semibold">{item.label}</span>
                  <span lang="ar" dir="rtl" className="text-ink-muted">
                    {item.labelAr}
                  </span>
                  {where(item) && <span className="text-small text-ink-muted">{where(item)}</span>}
                  {!item.active && <StatusBadge tone="neutral">{t("off")}</StatusBadge>}
                </summary>
                <div className="flex flex-col gap-4 py-4">
                  <OptionForm kind={kind} item={item} choices={choices} />
                  <OptionSwitch id={item.id} name={item.label} active={item.active} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
