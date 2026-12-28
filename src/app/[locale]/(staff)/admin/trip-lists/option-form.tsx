"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { useRouter } from "@/i18n/navigation";
import {
  answerOptionRequest,
  saveTripOption,
  setTripOptionActive,
} from "@/lib/trips/standard/option-actions";
import { OPTION_TEXT } from "@/lib/trips/standard/option-schemas";
import type { OptionItem } from "@/lib/trips/standard/review-queries";
import { useActionError } from "../use-action-error";

type Choice = { value: string; label: string };
export type OptionChoices = {
  destinations: Choice[];
  cities: Choice[];
  activities: Choice[];
  bring: Choice[];
};

type TextField = {
  name: string;
  stored?: string;
  max: number;
  arabic?: boolean;
  optional?: boolean;
};

/** English then Arabic, so both are written side by side. `stored` is the database's name. */
const TEXTS: Record<OptionItem["kind"], TextField[]> = {
  place: [
    { name: "line", max: OPTION_TEXT.line },
    { name: "lineAr", stored: "line_ar", max: OPTION_TEXT.line, arabic: true },
    { name: "see", max: OPTION_TEXT.see },
    { name: "seeAr", stored: "see_ar", max: OPTION_TEXT.see, arabic: true },
  ],
  activity: [
    { name: "noun", max: OPTION_TEXT.noun },
    { name: "nounAr", stored: "noun_ar", max: OPTION_TEXT.noun, arabic: true },
    { name: "verb", max: OPTION_TEXT.verb },
    { name: "headline", max: OPTION_TEXT.headline, optional: true },
    {
      name: "headlineAr",
      stored: "headline_ar",
      max: OPTION_TEXT.headline,
      arabic: true,
      optional: true,
    },
    { name: "gear", max: OPTION_TEXT.gear, optional: true },
    { name: "gearAr", stored: "gear_ar", max: OPTION_TEXT.gear, arabic: true, optional: true },
  ],
  meeting_point: [{ name: "mapUrl", stored: "map_url", max: 500 }],
};

const text = (value: unknown) => (typeof value === "string" ? value : "");
const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

/** Adds an item to a list, or changes one. */
export function OptionForm({
  kind,
  item,
  choices,
}: {
  kind: OptionItem["kind"];
  item?: OptionItem;
  choices: OptionChoices;
}) {
  const t = useTranslations("admin.tripLists");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const id = useId();
  const [state, setState] = useState<{ ok: boolean; text: string } | null>(null);
  // A new key empties the add form after a save; an edited item keeps what was typed.
  const [round, setRound] = useState(0);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (name: string) => text(data.get(name));
    const texts = Object.fromEntries(TEXTS[kind].map((field) => [field.name, read(field.name)]));
    const input = {
      id: item?.id ?? null,
      kind,
      label: read("label"),
      labelAr: read("labelAr"),
      ...texts,
      ...(kind === "place" ? { destinationId: read("destinationId"), do: data.getAll("do") } : {}),
      ...(kind === "activity"
        ? { free: data.get("free") === "on", bring: data.getAll("bring") }
        : {}),
      ...(kind === "meeting_point" ? { city: read("city") } : {}),
    };
    startTransition(async () => {
      const result = await saveTripOption(input);
      setState(
        result.ok
          ? { ok: true, text: t(item ? "saved" : "added") }
          : { ok: false, text: message(result.code) },
      );
      if (result.ok && !item) setRound((now) => now + 1);
      router.refresh();
    });
  }

  const checks = (name: "do" | "bring", offered: Choice[]) => (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-small font-semibold text-ink">{t(`fields.${name}.label`)}</legend>
      <p className="text-small text-ink-muted">{t(`fields.${name}.hint`)}</p>
      <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
        {offered.map((choice) => (
          <label key={choice.value} className="flex min-h-11 items-center gap-2 text-body text-ink">
            <input
              type="checkbox"
              name={name}
              value={choice.value}
              defaultChecked={list(item?.details[name]).includes(choice.value)}
              className="size-5 accent-primary"
            />
            {choice.label}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <form key={round} method="post" onSubmit={submit} className="flex flex-col gap-4">
      {state && <Notice tone={state.ok ? "success" : "error"}>{state.text}</Notice>}
      {kind === "place" && (
        <SelectField
          id={`${id}-destination`}
          name="destinationId"
          label={t("fields.destination.label")}
          defaultValue={item?.destinationId ?? ""}
          required
        >
          <option value="" />
          {choices.destinations.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </SelectField>
      )}
      {kind === "meeting_point" && (
        <SelectField
          id={`${id}-city`}
          name="city"
          label={t("fields.city.label")}
          defaultValue={item?.city ?? ""}
          required
        >
          <option value="" />
          {choices.cities.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </SelectField>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          id={`${id}-label`}
          name="label"
          label={t("fields.label.label")}
          hint={t("fields.label.hint")}
          defaultValue={item?.label}
          maxLength={OPTION_TEXT.label}
          required
        />
        <Field
          id={`${id}-labelAr`}
          name="labelAr"
          label={t("fields.labelAr.label")}
          defaultValue={item?.labelAr}
          maxLength={OPTION_TEXT.label}
          lang="ar"
          dir="rtl"
          required
        />
        {TEXTS[kind].map((field) => (
          <Field
            key={field.name}
            id={`${id}-${field.name}`}
            name={field.name}
            label={t(`fields.${field.name}.label` as "fields.line.label")}
            hint={t(`fields.${field.name}.hint` as "fields.line.hint")}
            defaultValue={text(item?.details[field.stored ?? field.name])}
            maxLength={field.max}
            required={!field.optional}
            {...(field.arabic ? { lang: "ar", dir: "rtl" } : {})}
          />
        ))}
      </div>
      {kind === "place" && checks("do", choices.activities)}
      {kind === "activity" && (
        <>
          <label className="flex min-h-11 items-center gap-2 text-body text-ink">
            <input
              type="checkbox"
              name="free"
              defaultChecked={item?.details.free === true}
              className="size-5 accent-primary"
            />
            {t("fields.free.label")}
          </label>
          {checks("bring", choices.bring)}
        </>
      )}
      <div>
        <Button type="submit" disabled={!ready} pending={pending}>
          {t(item ? "save" : "add")}
        </Button>
      </div>
    </form>
  );
}

/** Switches an item off for new answers; trips that use it keep it. */
export function OptionSwitch({ id, name, active }: { id: string; name: string; active: boolean }) {
  const t = useTranslations("admin.tripLists");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        disabled={!ready}
        pending={pending}
        aria-label={t(active ? "switchOffItem" : "switchOnItem", { name })}
        onClick={() =>
          startTransition(async () => {
            const result = await setTripOptionActive({ id, active: !active });
            setFailure(result.ok ? null : message(result.code));
            router.refresh();
          })
        }
      >
        {t(active ? "switchOff" : "switchOn")}
      </Button>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  );
}

export function RequestAnswer({ id, name }: { id: string; name: string }) {
  const t = useTranslations("admin.tripLists");
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const answer = (status: "added" | "declined") =>
    startTransition(async () => {
      const result = await answerOptionRequest({ id, status });
      setFailure(result.ok ? null : message(result.code));
      router.refresh();
    });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          disabled={!ready || pending}
          aria-label={t("markAddedItem", { name })}
          onClick={() => answer("added")}
        >
          {t("markAdded")}
        </Button>
        <Button
          variant="secondary"
          disabled={!ready || pending}
          aria-label={t("declineItem", { name })}
          onClick={() => answer("declined")}
        >
          {t("decline")}
        </Button>
      </div>
      {failure && <Notice tone="error">{failure}</Notice>}
    </div>
  );
}
