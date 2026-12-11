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
import type { AdminDeparture } from "@/lib/departures/queries";
import { DEPARTURE_DATES_MAX, DEPARTURE_SEATS_MAX } from "@/lib/departures/schemas";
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
};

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
}: Props) {
  const t = useTranslations("admin.trips.departures");
  const brandName = brand.name[useLocale() as AppLocale];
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
    return message(result.code, { date, floor: detail.floor ?? 0 });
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
          {t("intro", { hours: cutoffHours })}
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
            const when = formatDepartureDateTime(departure.departsAt);
            if (editingId === departure.id) {
              return (
                <EditDepartureForm
                  departure={departure}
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
            />
          )}
        </div>
      )}

      <AddDeparturesForm
        tripId={tripId}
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
  actions,
  below,
}: {
  rows: AdminDeparture[];
  salesCloseBefore: string;
  unlimited: boolean;
  departureBase: string | null;
  actions?: (departure: AdminDeparture) => ReactNode;
  below?: (departure: AdminDeparture) => ReactNode;
}) {
  const t = useTranslations("admin.trips.departures.columns");
  return (
    <div className="overflow-x-auto rounded-card border border-ink-muted/20">
      <table className="w-full min-w-[44rem] text-start text-body">
        <thead className="border-b border-ink-muted/20 text-small text-ink-muted">
          <tr>
            <th scope="col" className={headerCell}>
              {t("when")}
            </th>
            <th scope="col" className={headerCell}>
              {t("status")}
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
              <DepartureRows key={departure.id} extra={extra} columns={actions ? 7 : 6}>
                <td className={`${cell} font-semibold whitespace-nowrap`}>
                  {/* Spec 0004 AC-19: each departure's bookings live on its own page. */}
                  {departureBase ? (
                    <Link
                      href={`${departureBase}${departure.id}`}
                      className="text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                    >
                      <time dateTime={departure.departsAt}>
                        {formatDepartureDateTime(departure.departsAt)}
                      </time>
                    </Link>
                  ) : (
                    <time dateTime={departure.departsAt}>
                      {formatDepartureDateTime(departure.departsAt)}
                    </time>
                  )}
                </td>
                <td className={cell}>
                  <StatusCell departure={departure} salesCloseBefore={salesCloseBefore} />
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
  today,
  pending,
  ready,
  onClose,
  onSave,
}: {
  departure: AdminDeparture;
  today: string;
  pending: boolean;
  ready: boolean;
  onClose: () => void;
  onSave: (input: { id: string; date: string; time: string; seats: string }) => void;
}) {
  const t = useTranslations("admin.trips.departures.edit");
  const local = cairoParts(departure.departsAt);
  const [date, setDate] = useState(local.date);
  const [time, setTime] = useState(local.time);
  const [seats, setSeats] = useState(String(departure.allocated));
  const floor = departure.confirmed + departure.held;
  const locked = floor > 0;
  const prefix = `edit-${departure.id}`;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave({ id: departure.id, date, time, seats });
  }

  return (
    <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-body font-semibold text-ink">
          {t("title", { when: formatDepartureDateTime(departure.departsAt) })}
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
          disabled={locked}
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
          max={DEPARTURE_SEATS_MAX}
          value={seats}
          onChange={(event) => setSeats(event.target.value)}
        />
      </div>
      {locked && <p className="text-small text-ink-muted">{t("lockedHint")}</p>}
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
  today,
  pending,
  ready,
  onAdd,
}: {
  tripId: string;
  today: string;
  pending: boolean;
  ready: boolean;
  onAdd: (input: { tripId: string; dates: string[]; time: string; seats: string }) => void;
}) {
  const t = useTranslations("admin.trips.departures.add");
  const [dates, setDates] = useState<DateRow[]>([{ key: "d0", value: "" }]);
  const [time, setTime] = useState("");
  const [seats, setSeats] = useState("");

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onAdd({
      tripId,
      dates: dates.map((row) => row.value).filter((value) => value !== ""),
      time,
      seats,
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
          hint={t("timeHint")}
          name="time"
          type="time"
          value={time}
          onChange={(event) => setTime(event.target.value)}
        />
        <Field
          id="add-seats"
          label={t("seats")}
          hint={t("seatsHint")}
          name="seats"
          type="number"
          inputMode="numeric"
          min={1}
          max={DEPARTURE_SEATS_MAX}
          value={seats}
          onChange={(event) => setSeats(event.target.value)}
        />
      </div>
      <div>
        <Button type="submit" disabled={!ready || pending} pending={pending}>
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
