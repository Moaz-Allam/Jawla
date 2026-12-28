"use client";

import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { CloseIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { StatusBadge } from "@/components/ui/status-badge";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import {
  cancelDeparture,
  createDepartures,
  type DepartureActionResult,
  updateDeparture,
} from "@/lib/departures/actions";
import type { TripPriceBase } from "@/lib/departures/prices";
import type { AdminDeparture } from "@/lib/departures/queries";
import {
  type CreateDeparturesInput,
  DEPARTURE_DATES_MAX,
  DEPARTURE_SEATS_MAX,
  type UpdateDepartureInput,
} from "@/lib/departures/schemas";
import { formatEgp } from "@/lib/trips/format";
import { cairoParts, formatDepartureDateTime, formatLocalDate } from "@/lib/departures/time";
import { brand } from "@/config/brand";
import type { AppLocale } from "@/i18n/routing";
import { useActionError } from "../../use-action-error";

// Spec 0004 AC-1 to AC-6: a trip's departures with live seat counts from the database, adding
// several dates at once, editing seats (never below booked + held) and the time (only while nothing
// is booked or held), and cancelling a departure (owner 2026-12-11: bookings and all; the team is
// alerted to refund each confirmed booking). Times are always Egypt (Cairo) time. Shared by Admin and
// the agency portal.

type Props = {
  tripId: string;
  departures: AdminDeparture[];
  /** Today in Cairo, `YYYY-MM-DD` (from the server, so the page renders the same everywhere). */
  today: string;
  /** Departures leaving before this instant are inside the sales cutoff. */
  salesCloseBefore: string;
  cutoffHours: number;
  /** Owner 2026-12-11: the trip sells without a seat cap. */
  unlimited?: boolean;
  /** Where a departure's bookings page lives (`<base><departure id>`), or null for no link. */
  departureBase?: string | null;
  /**
   * Spec 0024: the trip's own prices in piasters (adult null on an unpriced draft; child null when
   * the trip has no child price, so dates take no child price either).
   */
  tripPrices: TripPriceBase;
  /** Spec 0031: a standard trip's dates leave at the form's time and never pass its largest group. */
  standard?: StandardDates | null;
};

type StandardDates = { time: string; maxSeats: number };

type Feedback = { tone: "success" | "error"; text: string } | null;

const cell = "px-4 py-3";
const headerCell = "px-4 py-3 text-start font-semibold";

function taken(departure: AdminDeparture): number {
  return departure.confirmed + departure.held;
}

export function DeparturesPanel({
  tripId,
  departures,
  today,
  salesCloseBefore,
  cutoffHours,
  unlimited = false,
  departureBase = `/admin/trips/${tripId}/departures/`,
  tripPrices,
  standard = null,
}: Props) {
  const t = useTranslations("admin.trips.departures");
  const locale = useLocale() as AppLocale;
  const brandName = brand.name[locale];
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [showPast, setShowPast] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const upcoming = departures.filter((d) => d.status === "scheduled" && !d.departed);
  const past = departures.filter((d) => d.status === "cancelled" || d.departed);

  /** Turns a refusal into a message, filling the date or floor the database reported. */
  function refusalText(result: Extract<DepartureActionResult<unknown>, { ok: false }>): string {
    const detail = result.detail ?? {};
    const date = typeof detail.date === "string" ? formatLocalDate(detail.date) : t("thisDate");
    return message(result.code, {
      date,
      floor: detail.floor ?? 0,
      max: detail.max ?? 0,
      min: detail.min ?? 0,
      time: detail.time ?? "",
    });
  }

  function run<T>(
    action: () => Promise<DepartureActionResult<T>>,
    success: string | ((data: T) => string),
    after?: () => void,
  ) {
    setFeedback(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setFeedback({
          tone: "success",
          text: typeof success === "function" ? success(result.data) : success,
        });
        after?.();
        router.refresh();
      } else {
        setFeedback({ tone: "error", text: refusalText(result) });
      }
    });
  }

  return (
    <section
      aria-labelledby="departures"
      className="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-card md:p-6"
    >
      <div>
        <h2 id="departures" className="text-h2 font-bold text-ink md:text-h2-lg">
          {t("title")}
        </h2>
        <p className="mt-1 max-w-2xl text-small text-ink-muted">
          {t(standard ? "introForm" : "intro", { hours: cutoffHours })}
        </p>
      </div>

      {feedback && (
        <Notice tone={feedback.tone === "success" ? "success" : "error"}>{feedback.text}</Notice>
      )}

      {upcoming.length === 0 ? (
        <p className="rounded-card border border-dashed border-ink-muted/40 p-4 text-body text-ink-muted">
          {t("empty")}
        </p>
      ) : (
        <DepartureTable
          rows={upcoming}
          salesCloseBefore={salesCloseBefore}
          unlimited={unlimited}
          departureBase={departureBase}
          tripPrices={tripPrices}
          actions={(departure) => (
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                disabled={!ready || pending}
                aria-expanded={editingId === departure.id}
                onClick={() => {
                  setCancellingId(null);
                  setEditingId(editingId === departure.id ? null : departure.id);
                }}
              >
                {t("edit.open")}
              </Button>
              <Button
                variant="destructive"
                disabled={!ready || pending}
                onClick={() => {
                  setEditingId(null);
                  setCancellingId(departure.id);
                }}
              >
                {t("cancel.open")}
              </Button>
            </div>
          )}
          below={(departure) => {
            const when = formatDepartureDateTime(departure.departsAt, locale);
            if (editingId === departure.id) {
              return (
                <EditDepartureForm
                  departure={departure}
                  tripPrices={tripPrices}
                  standard={standard}
                  today={today}
                  pending={pending}
                  ready={ready}
                  onClose={() => setEditingId(null)}
                  onSave={(input) =>
                    run(
                      () => updateDeparture(input),
                      t("edit.saved"),
                      () => setEditingId(null),
                    )
                  }
                />
              );
            }
            if (cancellingId === departure.id) {
              return (
                <div className="flex flex-col gap-3 rounded-card border border-danger/40 p-4">
                  <p className="text-body text-ink">{t("cancel.confirm", { when })}</p>
                  {taken(departure) > 0 && (
                    <Notice tone="error">
                      {t("cancel.withBookings", {
                        confirmed: departure.confirmed,
                        held: departure.held,
                        brand: brandName,
                      })}
                    </Notice>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="destructive"
                      disabled={!ready || pending}
                      pending={pending}
                      onClick={() =>
                        run(
                          () => cancelDeparture({ id: departure.id }),
                          (data) =>
                            data.confirmedBookings > 0
                              ? t("cancel.doneWithBookings", { brand: brandName })
                              : t("cancel.done"),
                          () => setCancellingId(null),
                        )
                      }
                    >
                      {t("cancel.yes")}
                    </Button>
                    <Button variant="secondary" onClick={() => setCancellingId(null)}>
                      {t("cancel.keep")}
                    </Button>
                  </div>
                </div>
              );
            }
            return null;
          }}
        />
      )}

      {past.length > 0 && (
        <div className="flex flex-col gap-3">
          <div>
            <Button
              variant="secondary"
              aria-expanded={showPast}
              onClick={() => setShowPast(!showPast)}
            >
              {showPast ? t("hidePast") : t("showPast", { count: past.length })}
            </Button>
          </div>
          {showPast && (
            <DepartureTable
              rows={past}
              salesCloseBefore={salesCloseBefore}
              unlimited={unlimited}
              departureBase={departureBase}
              tripPrices={tripPrices}
            />
          )}
        </div>
      )}

      <AddDeparturesForm
        key={standard ? `${standard.time}-${standard.maxSeats}` : "free"}
        tripId={tripId}
        tripPrices={tripPrices}
        standard={standard}
        today={today}
        pending={pending}
        ready={ready}
        onAdd={(input) =>
          run(() => createDepartures(input), t("add.added", { count: input.dates.length }))
        }
      />
    </section>
  );
}

function StatusCell({
  departure,
  salesCloseBefore,
}: {
  departure: AdminDeparture;
  salesCloseBefore: string;
}) {
  const t = useTranslations("admin.trips.departures.status");
  if (departure.status === "cancelled")
    return <StatusBadge tone="danger">{t("cancelled")}</StatusBadge>;
  if (departure.departed) return <StatusBadge tone="neutral">{t("departed")}</StatusBadge>;
  if (Date.parse(departure.departsAt) < Date.parse(salesCloseBefore)) {
    return <StatusBadge tone="warning">{t("salesClosed")}</StatusBadge>;
  }
  return <StatusBadge tone="success">{t("scheduled")}</StatusBadge>;
}

function DepartureTable({
  rows,
  salesCloseBefore,
  unlimited,
  departureBase,
  tripPrices,
  actions,
  below,
}: {
  rows: AdminDeparture[];
  salesCloseBefore: string;
  unlimited: boolean;
  departureBase: string | null;
  tripPrices: TripPriceBase;
  actions?: (departure: AdminDeparture) => ReactNode;
  below?: (departure: AdminDeparture) => ReactNode;
}) {
  const t = useTranslations("admin.trips.departures.columns");
  const td = useTranslations("admin.trips.departures");
  const locale = useLocale() as AppLocale;
  return (
    <div className="relative overflow-x-auto rounded-card border border-ink-muted/20">
      <table className="w-full min-w-[52rem] text-start text-body">
        <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
          <tr>
            <th scope="col" className={headerCell}>
              {t("when")}
            </th>
            <th scope="col" className={headerCell}>
              {t("status")}
            </th>
            <th scope="col" className={`${headerCell} text-end`}>
              {t("price")}
            </th>
            <th scope="col" className={`${headerCell} text-end`}>
              {t("allocated")}
            </th>
            <th scope="col" className={`${headerCell} text-end`}>
              {t("confirmed")}
            </th>
            <th scope="col" className={`${headerCell} text-end`}>
              {t("held")}
            </th>
            <th scope="col" className={`${headerCell} text-end`}>
              {t("available")}
            </th>
            {actions && (
              <th scope="col" className={headerCell}>
                <span className="sr-only">{t("actions")}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((departure) => {
            const extra = below?.(departure);
            return (
              <DepartureRows key={departure.id} extra={extra} columns={actions ? 8 : 7}>
                <td className={`${cell} font-semibold whitespace-nowrap`}>
                  {/* Spec 0004 AC-19: each departure's bookings live on its own page. */}
                  {departureBase ? (
                    <Link
                      href={`${departureBase}${departure.id}`}
                      className="text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <time dateTime={departure.departsAt}>
                        {formatDepartureDateTime(departure.departsAt, locale)}
                      </time>
                    </Link>
                  ) : (
                    <time dateTime={departure.departsAt}>
                      {formatDepartureDateTime(departure.departsAt, locale)}
                    </time>
                  )}
                </td>
                <td className={cell}>
                  <StatusCell departure={departure} salesCloseBefore={salesCloseBefore} />
                </td>
                <td className={`${cell} text-end whitespace-nowrap tabular-nums`}>
                  {/* Spec 0024 AC-10: the date's own price, or "Trip price". */}
                  {departure.adultPricePiasters === null ? (
                    <span className="text-ink-muted">{td("tripPrice")}</span>
                  ) : (
                    <span dir="ltr">{formatEgp(departure.adultPricePiasters, locale)}</span>
                  )}
                  {departure.childPricePiasters !== null && tripPrices.childPiasters !== null && (
                    <span className="block text-small text-ink-muted" dir="ltr">
                      {formatEgp(departure.childPricePiasters, locale)}
                    </span>
                  )}
                </td>
                <td className={`${cell} text-end tabular-nums`}>{departure.allocated}</td>
                <td className={`${cell} text-end tabular-nums`}>{departure.confirmed}</td>
                <td className={`${cell} text-end tabular-nums`}>{departure.held}</td>
                <td className={`${cell} text-end font-semibold tabular-nums`}>
                  {unlimited ? t("unlimited") : departure.available}
                </td>
                {actions && <td className={cell}>{actions(departure)}</td>}
              </DepartureRows>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function DepartureRows({
  children,
  extra,
  columns,
}: {
  children: ReactNode;
  extra: ReactNode;
  columns: number;
}) {
  return (
    <>
      <tr className="border-b border-ink-muted/10 last:border-b-0">{children}</tr>
      {extra && (
        <tr className="border-b border-ink-muted/10">
          <td colSpan={columns} className="bg-bg px-4 py-4">
            {extra}
          </td>
        </tr>
      )}
    </>
  );
}

function EditDepartureForm({
  departure,
  tripPrices,
  standard,
  today,
  pending,
  ready,
  onClose,
  onSave,
}: {
  departure: AdminDeparture;
  tripPrices: TripPriceBase;
  standard: StandardDates | null;
  today: string;
  pending: boolean;
  ready: boolean;
  onClose: () => void;
  onSave: (input: UpdateDepartureInput) => void;
}) {
  const t = useTranslations("admin.trips.departures.edit");
  const locale = useLocale() as AppLocale;
  const local = cairoParts(departure.departsAt);
  const floor = departure.confirmed + departure.held;
  const locked = floor > 0;
  const [date, setDate] = useState(local.date);
  const [time, setTime] = useState(standard && !locked ? standard.time : local.time);
  const [seats, setSeats] = useState(String(departure.allocated));
  const [adultPrice, setAdultPrice] = useState(egpText(departure.adultPricePiasters));
  const [childPrice, setChildPrice] = useState(egpText(departure.childPricePiasters));
  const prefix = `edit-${departure.id}`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({
      id: departure.id,
      date,
      time,
      seats,
      adultPriceEgp: adultPrice,
      childPriceEgp: tripPrices.childPiasters === null ? null : childPrice,
    });
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-body font-semibold text-ink">
          {t("title", { when: formatDepartureDateTime(departure.departsAt, locale) })}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("close")}
          className="inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <CloseIcon />
        </button>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          id={`${prefix}-date`}
          label={t("date")}
          name="date"
          type="date"
          min={today}
          value={date}
          disabled={locked}
          onChange={(event) => setDate(event.target.value)}
        />
        <Field
          id={`${prefix}-time`}
          label={t("time")}
          name="time"
          type="time"
          value={time}
          disabled={locked || standard !== null}
          hint={standard && !locked ? t("timeFromForm") : undefined}
          onChange={(event) => setTime(event.target.value)}
        />
        <Field
          id={`${prefix}-seats`}
          label={t("seats")}
          hint={locked ? t("seatsHint", { floor }) : undefined}
          name="seats"
          type="number"
          inputMode="numeric"
          min={floor}
          max={standard?.maxSeats ?? DEPARTURE_SEATS_MAX}
          value={seats}
          onChange={(event) => setSeats(event.target.value)}
        />
      </div>
      {locked && <p className="text-small text-ink-muted">{t("lockedHint")}</p>}
      <PriceFields
        prefix={prefix}
        tripPrices={tripPrices}
        labels={{
          adult: t("adultPrice"),
          child: t("childPrice"),
          hint: (price) => t("pricesHint", { price }),
        }}
        adult={adultPrice}
        child={childPrice}
        onAdult={setAdultPrice}
        onChild={setChildPrice}
      />
      <div>
        <Button type="submit" disabled={!ready || pending} pending={pending}>
          {t("save")}
        </Button>
      </div>
    </form>
  );
}

type DateRow = { key: string; value: string };

function AddDeparturesForm({
  tripId,
  tripPrices,
  standard,
  today,
  pending,
  ready,
  onAdd,
}: {
  tripId: string;
  tripPrices: TripPriceBase;
  standard: StandardDates | null;
  today: string;
  pending: boolean;
  ready: boolean;
  onAdd: (input: CreateDeparturesInput & { dates: string[] }) => void;
}) {
  const t = useTranslations("admin.trips.departures.add");
  const [dates, setDates] = useState<DateRow[]>([{ key: "d0", value: "" }]);
  const [time, setTime] = useState(standard?.time ?? "");
  const [seats, setSeats] = useState(standard ? String(standard.maxSeats) : "");
  const [adultPrice, setAdultPrice] = useState("");
  const [childPrice, setChildPrice] = useState("");

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onAdd({
      tripId,
      dates: dates.map((row) => row.value).filter((value) => value !== ""),
      time,
      seats,
      adultPriceEgp: adultPrice,
      childPriceEgp: tripPrices.childPiasters === null ? null : childPrice,
    });
  }

  return (
    <form
      method="post"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="add-departures"
      className="flex flex-col gap-4 rounded-card bg-bg p-4 md:p-5"
    >
      <div>
        <h3 id="add-departures" className="text-body font-semibold text-ink">
          {t("title")}
        </h3>
        <p className="text-small text-ink-muted">{t("intro")}</p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {dates.map((row, index) => (
          <li key={row.key} className="flex items-end gap-2">
            <div className="flex-1">
              <Field
                id={`add-date-${row.key}`}
                label={t("date", { number: index + 1 })}
                name="dates"
                type="date"
                min={today}
                value={row.value}
                onChange={(event) =>
                  setDates(
                    dates.map((other) =>
                      other.key === row.key ? { ...other, value: event.target.value } : other,
                    ),
                  )
                }
              />
            </div>
            {dates.length > 1 && (
              <button
                type="button"
                aria-label={t("removeDate", { number: index + 1 })}
                onClick={() => setDates(dates.filter((other) => other.key !== row.key))}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <CloseIcon />
              </button>
            )}
          </li>
        ))}
      </ul>
      <div>
        <Button
          variant="secondary"
          disabled={dates.length >= DEPARTURE_DATES_MAX}
          onClick={() => setDates([...dates, { key: crypto.randomUUID(), value: "" }])}
        >
          {t("addDate")}
        </Button>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="add-time"
          label={t("time")}
          hint={standard ? t("timeFromForm") : t("timeHint")}
          name="time"
          type="time"
          value={time}
          disabled={standard !== null}
          onChange={(event) => setTime(event.target.value)}
        />
        <Field
          id="add-seats"
          label={t("seats")}
          hint={standard ? t("seatsFromForm", { max: standard.maxSeats }) : t("seatsHint")}
          name="seats"
          type="number"
          inputMode="numeric"
          min={1}
          max={standard?.maxSeats ?? DEPARTURE_SEATS_MAX}
          value={seats}
          onChange={(event) => setSeats(event.target.value)}
        />
      </div>
      <PriceFields
        prefix="add"
        tripPrices={tripPrices}
        labels={{
          adult: t("adultPrice"),
          child: t("childPrice"),
          hint: (price) => t("pricesHint", { price }),
        }}
        adult={adultPrice}
        child={childPrice}
        onAdult={setAdultPrice}
        onChild={setChildPrice}
      />
      <div>
        <Button type="submit" disabled={!ready || pending} pending={pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}

/** Whole pounds for a price field, or empty. */
function egpText(piasters: number | null): string {
  return piasters === null ? "" : String(piasters / 100);
}

/**
 * Spec 0024 AC-10: a date's own prices, both optional (empty uses the trip price). The child price
 * shows only for a trip with a child price.
 */
function PriceFields({
  prefix,
  tripPrices,
  labels,
  adult,
  child,
  onAdult,
  onChild,
}: {
  prefix: string;
  tripPrices: TripPriceBase;
  labels: { adult: string; child: string; hint: (price: string) => string };
  adult: string;
  child: string;
  onAdult: (value: string) => void;
  onChild: (value: string) => void;
}) {
  const locale = useLocale() as AppLocale;
  const tripPrice =
    tripPrices.adultPiasters === null
      ? null
      : [tripPrices.adultPiasters, tripPrices.childPiasters]
          .filter((value): value is number => value !== null)
          .map((value) => formatEgp(value, locale))
          .join(" / ");
  return (
    <div className="flex flex-col gap-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${prefix}-adult-price`}
          label={labels.adult}
          name="adultPriceEgp"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          value={adult}
          onChange={(event) => onAdult(event.target.value)}
        />
        {tripPrices.childPiasters !== null && (
          <Field
            id={`${prefix}-child-price`}
            label={labels.child}
            name="childPriceEgp"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={child}
            onChange={(event) => onChild(event.target.value)}
          />
        )}
      </div>
      {tripPrice !== null && <p className="text-small text-ink-muted">{labels.hint(tripPrice)}</p>}
    </div>
  );
}
