"use client";

import { formatNumber, localeTag } from "@/lib/trips/format";
import {
  type AnswerId,
  type Answers,
  placeKey,
  type Stop,
  type Typed,
  typedKey,
} from "@/lib/trips/standard/answers";
import { priceTarget, stopAt } from "@/lib/trips/helper/merge";
import type { Proposal } from "@/lib/trips/helper/types";
import { ON_THE_ROAD, OTHER } from "@/lib/trips/standard/lists";
import { useLabel, useMinutesText, useTripForm } from "./context";
import { LISTS, NUMBERS } from "./question-card";

/** An answer as one line of text (spec 0038): what the chat shows for a proposal and for the draft. */
export function useAnswerText() {
  const { options, w, locale } = useTripForm();
  const label = useLabel();
  const minutesText = useMinutesText();
  const list = (items: string[]) =>
    new Intl.ListFormat(localeTag(locale), { type: "conjunction" }).format(items);
  const egp = (price: number) => w("helper.egp", { n: formatNumber(price, locale) });

  const placeName = (key: string, stops: readonly Stop[] = []): string => {
    const stop = stops.find((item) => placeKey(item) === key);
    if (stop?.place === OTHER) return stop.placeName ?? w("form.placeUnnamed");
    return label(options.places.find((place) => place.code === key));
  };
  const priceText = ({ egp: price, foreignEgp }: Pick<Typed, "egp" | "foreignEgp">) =>
    price === undefined
      ? ""
      : foreignEgp === undefined
        ? egp(price)
        : list([
            w("helper.egyptians", { price: egp(price) }),
            w("helper.others", { price: egp(foreignEgp) }),
          ]);
  const stopText = (stop: Stop, named = true): string => {
    const facts = [
      ...(stop.day === undefined ? [] : [w("form.dayN", { n: formatNumber(stop.day, locale) })]),
      ...(stop.minutes === undefined ? [] : [minutesText(stop.minutes)]),
      ...(stop.typed ?? []).map((item) => {
        const details = [
          item.cost ? w(`lists.costs.${item.cost}`) : "",
          item.optional ? w(`helper.optional.${item.optional}`) : "",
          item.cost === "extra" ? priceText(item) : "",
        ].filter(Boolean);
        return details.length > 0 ? `${item.text} (${details.join(" · ")})` : item.text;
      }),
      ...stop.doing.map((item) =>
        label(options.activities.find((activity) => activity.code === item.id)),
      ),
    ];
    // Under its own name, the place is said again only when there is nothing else to say.
    const name = named || facts.length === 0 ? [placeName(placeKey(stop), [stop])] : [];
    return [...name, ...facts].filter(Boolean).join(" · ");
  };
  const mealText = (id: string, answers: Answers): string => {
    const meal = answers.meals?.find((item) => item.id === id);
    if (!meal) return "";
    const at =
      meal.at === ON_THE_ROAD
        ? w("form.onTheRoad")
        : meal.at
          ? placeName(meal.at, answers.stops)
          : "";
    return [
      w(`lists.meals.${id}.label`),
      w(`lists.mealCosts.${meal.cost}`),
      meal.style ? w(`lists.mealStyles.${meal.style}.label`) : "",
      at,
    ]
      .filter(Boolean)
      .join(" · ");
  };

  /** One question's answer in these answers; empty while there is none. */
  const answerText = (id: AnswerId, answers: Answers): string => {
    const value = answers[id];
    if (value === undefined) return "";
    if (id === "stops") return (answers.stops ?? []).map((stop) => stopText(stop)).join("\n");
    if (id === "meals") {
      return (answers.meals ?? []).map((meal) => mealText(meal.id, answers)).join("\n");
    }
    if (id === "price" || id === "childPrice") return egp(value as number);
    if (id === "driveMinutes") return minutesText(value as number);
    const number = NUMBERS[id];
    if (number) return `${formatNumber(value as number, locale)} ${w(number.unit)}`;
    if (id === "meetingPoints") {
      return list(
        (value as string[]).map((code) =>
          label(options.meetingPoints.find((point) => point.code === code)),
        ),
      );
    }
    if (id === "destination") {
      const to = options.destinations.find((item) => item.slug === value);
      return (locale === "ar" ? to?.nameAr : null) ?? to?.name ?? "";
    }
    if (id === "join") {
      const ways = value === "both" ? ["meeting", "hotel"] : [value as string];
      return list(ways.map((way) => w(`lists.joins.${way}`)));
    }
    const words = LISTS[id];
    if (words) {
      return list(
        (Array.isArray(value) ? value : [value]).map((item) => w(words.words(String(item)))),
      );
    }
    return typeof value === "string" ? value : w("form.done");
  };

  /** The part of the answers one proposal speaks of. */
  const proposalText = (proposal: Proposal, answers: Answers): string => {
    if (proposal.kind === "answer") return answerText(proposal.id, answers);
    if (proposal.kind === "meal") return mealText(proposal.meal.id, answers);
    if (proposal.kind === "stop") {
      const stop = (answers.stops ?? [])[stopAt(answers.stops ?? [], proposal.stop)];
      return stop ? stopText(stop, false) : "";
    }
    const target = priceTarget(proposal, answers);
    const item = target ? answers.stops?.[target.stop]?.typed?.[target.activity] : undefined;
    if (!item) return "";
    return priceText(item) || (item.cost ? w(`lists.costs.${item.cost}`) : "");
  };

  /** What a proposal answers, in the form's own words. */
  const proposalTitle = (proposal: Proposal, answers: Answers): string => {
    if (proposal.kind === "answer") return w(`questions.${proposal.id}.ask`);
    if (proposal.kind === "stop") return placeName(placeKey(proposal.stop), [proposal.stop]);
    if (proposal.kind === "meal") return w(`lists.meals.${proposal.meal.id}.label`);
    return w("helper.priceOf", {
      activity:
        (answers.stops ?? [])
          .flatMap((stop) => stop.typed ?? [])
          .find((item) => typedKey(item.text) === typedKey(proposal.activity))?.text ??
        proposal.activity,
      place: placeName(proposal.place, answers.stops),
    });
  };
  return { answerText, proposalText, proposalTitle };
}
