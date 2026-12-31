"use client";

import type { Meal } from "@/lib/trips/standard/answers";
import { COSTS, LIMITS, MEAL_STYLES, MEALS, ON_THE_ROAD, OTHER } from "@/lib/trips/standard/lists";
import { useLabel, useTripForm } from "./context";
import { NumberInput, PickOne, questionClass } from "./controls";

/** Each meal: in the price or not; when it is, what kind and where (or on how many days). */
export function MealsField() {
  const { answers, set, options, w } = useTripForm();
  const label = useLabel();
  const meals = answers.meals ?? [];
  const overnight = answers.length === "overnight";
  // Spec 0035: a place the agency named itself has no code of its own, so a meal is not placed there;
  // "On the way" or a listed place says where it is.
  const places = [
    ...new Set((answers.stops ?? []).map((stop) => stop.place).filter((place) => place !== OTHER)),
  ];

  const save = (id: Meal["id"], next: Partial<Meal>) => {
    const before: Meal = meals.find((meal) => meal.id === id) ?? { id, cost: "extra" };
    const meal = Object.fromEntries(
      Object.entries({ ...before, ...next }).filter(([, value]) => value !== undefined),
    ) as Meal;
    // In the order of the day, whatever is answered first.
    set(
      "meals",
      MEALS.flatMap((item) => (item === id ? [meal] : meals.filter((other) => other.id === item))),
    );
  };

  return (
    <section aria-labelledby="question-meals" className="flex flex-col gap-4">
      <div data-ask="" className="flex flex-col gap-1">
        <h3 id="question-meals" className={questionClass}>
          {w("questions.meals.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.meals.why")}</p>
      </div>
      <ul className="flex flex-col gap-4">
        {MEALS.map((id) => {
          const meal = meals.find((item) => item.id === id);
          const name = w(`lists.meals.${id}.label`);
          return (
            <li
              key={id}
              className="flex flex-col gap-4 rounded-card border border-ink-muted/25 bg-bg p-4"
            >
              <PickOne
                small
                label={name}
                choices={COSTS.map((cost) => ({
                  value: cost,
                  label: w(`lists.mealCosts.${cost}`),
                }))}
                value={meal?.cost}
                onChange={(cost) =>
                  save(
                    id,
                    cost === "included"
                      ? { cost }
                      : { cost: "extra", style: undefined, at: undefined, times: undefined },
                  )
                }
              />
              {meal?.cost === "included" && (
                <>
                  <PickOne
                    small
                    label={w("form.mealKind", { meal: name })}
                    choices={MEAL_STYLES.map((style) => ({
                      value: style,
                      label: w(`lists.mealStyles.${style}.label`),
                    }))}
                    value={meal.style}
                    onChange={(style) => save(id, { style: style as Meal["style"] })}
                  />
                  {overnight ? (
                    <NumberInput
                      small
                      label={w("form.mealTimes", { meal: name })}
                      unit=""
                      value={meal.times}
                      range={{ min: 1, max: (answers.nights ?? LIMITS.nights.max) + 1 }}
                      step={1}
                      onChange={(times) => save(id, { times })}
                    />
                  ) : (
                    <PickOne
                      small
                      label={w("form.mealWhere", { meal: name })}
                      choices={[
                        ...places.map((code) => ({
                          value: code,
                          label: label(options.places.find((place) => place.code === code)),
                        })),
                        { value: ON_THE_ROAD, label: w("form.onTheRoad") },
                      ]}
                      value={meal.at}
                      onChange={(at) => save(id, { at })}
                    />
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
