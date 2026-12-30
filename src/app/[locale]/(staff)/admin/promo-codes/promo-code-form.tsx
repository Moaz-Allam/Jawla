"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useRouter } from "@/i18n/navigation";
import { savePromoCode, setPromoStatus } from "@/lib/promo/actions";
import { cairoDay, cairoLastDay } from "@/lib/promo/cairo-dates";
import { generateCode } from "@/lib/promo/code";
import type { PromoChoices, PromoCodeRow } from "@/lib/promo/queries";
import { useActionError } from "../use-action-error";

// Spec 0032 AC-1: create a promo code, or change one. Once any booking carries a code its text is
// locked, and once a tourist paid with it its percent is too (the database refuses both); the form
// says so and shows them read only.

type Props = {
  code?: PromoCodeRow;
  choices: PromoChoices;
  /** Today in Cairo, the default start of a new code. */
  today: string;
};

const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value : "");

export function PromoCodeForm({ code, choices, today }: Props) {
  const t = useTranslations("admin.promoCodes");
  const message = useActionError();
  const router = useRouter();
  const id = useId();
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  const [scope, setScope] = useState<PromoCodeRow["scope"]>(code?.scope ?? "all");
  const [value, setValue] = useState(code?.code ?? "");
  const [round, setRound] = useState(0);
  const [pending, startTransition] = useTransition();
  const codeLocked = code?.codeLocked ?? false;
  const percentLocked = code?.percentLocked ?? false;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = {
      id: code?.id ?? null,
      label: text(data.get("label")),
      code: codeLocked ? (code?.code ?? "") : value,
      percent: percentLocked ? String(code?.percent ?? "") : text(data.get("percent")),
      startsOn: text(data.get("startsOn")),
      endsOn: text(data.get("endsOn")),
      maxDiscountEgp: text(data.get("maxDiscountEgp")),
      firstBookingOnly: data.get("firstBookingOnly") === "on",
      scope,
      agencyIds: data.getAll("agencyIds").map(String),
      tripIds: data.getAll("tripIds").map(String),
      status: code?.status ?? "active",
    };
    startTransition(async () => {
      const result = await savePromoCode(input);
      setState(
        result.ok
          ? { ok: true, text: t(code ? "saved" : "created") }
          : { ok: false, text: message(result.code) },
      );
      if (result.ok && !code) {
        setValue("");
        setScope("all");
        setRound((now) => now + 1);
      }
      router.refresh();
    });
  }

  const checks = (
    name: "agencyIds" | "tripIds",
    items: { id: string; label: string }[],
    chosen: string[],
  ) => (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-small font-semibold text-ink">{t(`fields.${name}`)}</legend>
      <div className="grid max-h-72 gap-x-4 overflow-y-auto rounded-field border border-ink-muted/30 p-3 sm:grid-cols-2">
        {items.map((item) => (
          <label key={item.id} className="flex min-h-11 items-center gap-2 text-body text-ink">
            <input
              type="checkbox"
              name={name}
              value={item.id}
              defaultChecked={chosen.includes(item.id)}
              className="size-5 shrink-0 accent-primary"
            />
            <span dir="auto">{item.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <form key={round} method="post" onSubmit={submit} className="flex flex-col gap-4">
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.text}</Notice>}
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          id={`${id}-label`}
          name="label"
          label={t("fields.label")}
          hint={t("fields.labelHint")}
          defaultValue={code?.label}
          maxLength={80}
          required
        />
        <div className="flex flex-col gap-1.5">
          <Field
            id={`${id}-code`}
            name="code"
            label={t("fields.code")}
            hint={codeLocked ? t("fields.lockedHint") : t("fields.codeHint")}
            value={value}
            onChange={(event) => setValue(event.target.value.toUpperCase())}
            readOnly={codeLocked}
            maxLength={20}
            autoComplete="off"
            spellCheck={false}
            dir="ltr"
            className="uppercase read-only:bg-muted"
            required
          />
          {!codeLocked && (
            <button
              type="button"
              onClick={() => setValue(generateCode())}
              className="min-h-11 self-start text-small font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {t("generate")}
            </button>
          )}
        </div>
        <Field
          id={`${id}-percent`}
          name="percent"
          type="number"
          inputMode="numeric"
          min={1}
          max={90}
          step={1}
          label={t("fields.percent")}
          hint={percentLocked ? t("fields.lockedHint") : t("fields.percentHint")}
          defaultValue={code?.percent}
          readOnly={percentLocked}
          className="read-only:bg-muted"
          required
        />
        <Field
          id={`${id}-cap`}
          name="maxDiscountEgp"
          type="number"
          inputMode="numeric"
          min={1}
          step={1}
          label={t("fields.cap")}
          hint={t("fields.capHint")}
          defaultValue={
            code?.maxDiscountPiasters ? String(code.maxDiscountPiasters / 100) : undefined
          }
        />
        <Field
          id={`${id}-starts`}
          name="startsOn"
          type="date"
          label={t("fields.startsOn")}
          hint={t("fields.datesHint")}
          defaultValue={code ? cairoDay(code.startsAt) : today}
          required
        />
        <Field
          id={`${id}-ends`}
          name="endsOn"
          type="date"
          label={t("fields.endsOn")}
          hint={t("fields.endsHint")}
          defaultValue={code?.endsAt ? cairoLastDay(code.endsAt) : undefined}
        />
      </div>
      <label className="flex min-h-11 items-center gap-2 text-body text-ink">
        <input
          type="checkbox"
          name="firstBookingOnly"
          defaultChecked={code?.firstBookingOnly ?? false}
          className="size-5 accent-primary"
        />
        {t("fields.firstBookingOnly")}
      </label>
      <SelectField
        id={`${id}-scope`}
        name="scope"
        label={t("fields.scope")}
        value={scope}
        onChange={(event) => setScope(event.target.value as PromoCodeRow["scope"])}
      >
        <option value="all">{t("scope.all")}</option>
        <option value="agencies">{t("scope.agencies")}</option>
        <option value="trips">{t("scope.trips")}</option>
      </SelectField>
      {scope === "agencies" &&
        checks(
          "agencyIds",
          choices.agencies.map((agency) => ({ id: agency.id, label: agency.name })),
          code?.agencyIds ?? [],
        )}
      {scope === "trips" &&
        checks(
          "tripIds",
          choices.trips.map((trip) => ({
            id: trip.id,
            label: trip.agencyName ? `${trip.title} · ${trip.agencyName}` : trip.title,
          })),
          code?.tripIds ?? [],
        )}
      <div>
        <Button type="submit" pending={pending}>
          {t(code ? "save" : "create")}
        </Button>
      </div>
    </form>
  );
}

/** Pause, activate, or archive a code. */
export function PromoStatusButtons({ id, status }: { id: string; status: PromoCodeRow["status"] }) {
  const t = useTranslations("admin.promoCodes");
  const message = useActionError();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const move = (next: PromoCodeRow["status"]) =>
    startTransition(async () => {
      const result = await setPromoStatus({ id, status: next });
      setError(result.ok ? null : message(result.code));
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {status !== "active" && (
          <Button variant="secondary" pending={pending} onClick={() => move("active")}>
            {t("activate")}
          </Button>
        )}
        {status === "active" && (
          <Button variant="secondary" pending={pending} onClick={() => move("paused")}>
            {t("pause")}
          </Button>
        )}
        {status !== "archived" && (
          <Button variant="secondary" pending={pending} onClick={() => move("archived")}>
            {t("archive")}
          </Button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
