"use client";

import { createContext, type ReactNode, useContext, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { MinusIcon, PlusIcon } from "@/components/ui/icons";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { Link, useRouter } from "@/i18n/navigation";
import { setDepartureSeats } from "@/lib/portal/actions";
import type { AppLocale } from "@/i18n/routing";
import { parseSeatsInput, SEATS_MAX, SEATS_MIN } from "@/lib/portal/schemas";
import { formatNumber } from "@/lib/trips/format";

// Spec 0007 AC-6, AC-7: the agency's "Total seats" editor for one upcoming departure. Steps by 1
// between 0 and 500 (never limited to the floor: the database refuses below it, with the numbers it
// read under the lock). Refusals keep the typed value and refresh the page's counts.

const ACCESS_CODES = new Set([
  "unauthenticated",
  "access_disabled",
  "must_change_password",
  "forbidden",
]);
/** Refusals after which the departure leaves the upcoming list (so the row and its message go away). */
const GONE_CODES = new Set(["departure_departed", "departure_cancelled", "not_found"]);

type Outcome =
  | { kind: "idle" }
  | { kind: "saved" }
  | { kind: "field" }
  | { kind: "error"; code: string; detail?: Record<string, string | number> };

const GoneContext = createContext<(code: string) => void>(() => {});

/** Holds the reason a departure left the list, above the table, after its row is gone. */
export function SeatEditorNotices({ children }: { children: ReactNode }) {
  const t = useTranslations("portal.editor.errors");
  const [gone, setGone] = useState<string | null>(null);
  return (
    <GoneContext.Provider value={setGone}>
      {gone && (
        <Notice tone="error" className="mb-3">
          {t(gone as "not_found")}
        </Notice>
      )}
      {children}
    </GoneContext.Provider>
  );
}

const stepClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-ink-muted/40 bg-surface text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:text-ink-muted disabled:hover:bg-surface";

export function PortalSeatEditor({
  departureId,
  allocated,
  confirmed,
  held,
  dateLabel,
}: {
  departureId: string;
  allocated: number;
  confirmed: number;
  held: number;
  /** The departure's date and time, for screen readers (several editors share one page). */
  dateLabel: string;
}) {
  const t = useTranslations("portal.editor");
  const tStaff = useTranslations("staff.errors");
  const router = useRouter();
  const locale = useLocale() as AppLocale;
  const n = (value: number) => formatNumber(value, locale);
  const reportGone = useContext(GoneContext);
  const hydrated = useHydrated();
  const [value, setValue] = useState(String(allocated));
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const [pending, startTransition] = useTransition();
  const id = `seats-${departureId}`;
  const floor = confirmed + held;

  function step(delta: number) {
    const current = parseSeatsInput(value) ?? allocated;
    setValue(String(Math.min(SEATS_MAX, Math.max(SEATS_MIN, current + delta))));
    setOutcome({ kind: "idle" });
  }

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const seats = parseSeatsInput(value);
    if (seats === null) {
      setOutcome({ kind: "field" });
      return;
    }
    startTransition(async () => {
      const result = await setDepartureSeats({ departureId, seats });
      if (result.ok) {
        setValue(String(result.data.allocated));
        setOutcome({ kind: "saved" });
        return;
      }
      if (result.code === "invalid_seats") setOutcome({ kind: "field" });
      else setOutcome({ kind: "error", code: result.code, detail: result.detail });
      if (GONE_CODES.has(result.code)) reportGone(result.code);
      router.refresh();
    });
  }

  const current = parseSeatsInput(value);
  const fieldError = outcome.kind === "field" ? t("errors.invalid_seats") : undefined;
  const describedBy = [`${id}-hint`, fieldError ? `${id}-error` : null].filter(Boolean).join(" ");

  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        {`${t("label")}, ${dateLabel}`}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            className={stepClass}
            aria-label={t("decrease")}
            aria-controls={id}
            disabled={!hydrated || pending || (current !== null && current <= SEATS_MIN)}
            onClick={() => step(-1)}
          >
            <MinusIcon className="size-5" />
          </button>
          <input
            id={id}
            name="seats"
            type="number"
            inputMode="numeric"
            min={SEATS_MIN}
            max={SEATS_MAX}
            step={1}
            value={value}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              setValue(event.target.value);
              setOutcome({ kind: "idle" });
            }}
            className="h-11 w-20 rounded-control border border-ink-muted bg-surface px-2 text-center text-body text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary aria-invalid:border-danger"
          />
          <button
            type="button"
            className={stepClass}
            aria-label={t("increase")}
            aria-controls={id}
            disabled={!hydrated || pending || (current !== null && current >= SEATS_MAX)}
            onClick={() => step(1)}
          >
            <PlusIcon className="size-5" />
          </button>
        </div>
        <Button type="submit" variant="secondary" disabled={!hydrated} pending={pending}>
          {t("save")}
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-small text-ink-muted">
        {t("hint", { floor: n(floor), confirmed: n(confirmed), held: n(held) })}
      </p>
      {fieldError && (
        <p id={`${id}-error`} className="text-small font-semibold text-danger">
          {fieldError}
        </p>
      )}
      <Feedback outcome={outcome} t={t} tStaff={tStaff} n={n} />
    </form>
  );
}

function Feedback({
  outcome,
  t,
  tStaff,
  n,
}: {
  outcome: Outcome;
  n: (value: number) => string;
  t: ReturnType<typeof useTranslations<"portal.editor">>;
  tStaff: ReturnType<typeof useTranslations<"staff.errors">>;
}) {
  if (outcome.kind === "saved") {
    return (
      <p role="status" className="text-small font-semibold text-success">
        {t("saved")}
      </p>
    );
  }
  if (outcome.kind !== "error") return null;
  const { code, detail = {} } = outcome;
  if (ACCESS_CODES.has(code)) {
    return (
      <p role="alert" className="text-small font-semibold text-danger">
        {tStaff(code as "unauthenticated")}{" "}
        <Link href="/login" className="underline underline-offset-4">
          {t("signIn")}
        </Link>
      </p>
    );
  }
  let message: string;
  if (code === "allocation_below_floor") {
    message = t("errors.allocation_below_floor", {
      floor: n(Number(detail.floor ?? 0)),
      confirmed: n(Number(detail.confirmed ?? 0)),
      held: n(Number(detail.held ?? 0)),
    });
  } else if (code === "seats_above_group") {
    message = t("errors.seats_above_group", { max: n(Number(detail.max ?? 0)) });
  } else if (
    code === "departure_departed" ||
    code === "departure_cancelled" ||
    code === "not_found"
  ) {
    message = t(`errors.${code}`);
  } else {
    message = t("errors.unexpected");
  }
  return (
    <p role="alert" className="text-small font-semibold text-danger">
      {message}
    </p>
  );
}
