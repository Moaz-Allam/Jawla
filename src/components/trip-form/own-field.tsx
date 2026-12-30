"use client";

import type { OwnAnswer } from "@/lib/trips/standard/answers";
import { LIMITS, OWN_COSTS } from "@/lib/trips/standard/lists";
import { ownActivities } from "@/lib/trips/standard/questions";
import { useTripForm } from "./context";
import { NumberInput, PickOne, questionClass } from "./controls";

/** One answer for each activity the traveler wrote (spec 0033 AC-8): in the price, extra, or no. */
export function OwnField() {
  const { answers, set, options, w } = useTripForm();
  const save = (next: OwnAnswer) =>
    set("own", [...(answers.own ?? []).filter((item) => item.n !== next.n), next]);

  return (
    <section aria-labelledby="question-own" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="question-own" className={questionClass}>
          {w("questions.own.ask")}
        </h3>
        <p className="text-small text-ink-muted">{w("questions.own.why")}</p>
      </div>
      <ul data-ph-mask className="ph-no-capture flex flex-col gap-4">
        {ownActivities(answers, options).map(({ n, text, cost, egp }) => (
          <li
            key={n}
            className="flex flex-col gap-4 rounded-card border border-ink-muted/25 bg-bg p-4"
          >
            <PickOne
              small
              label={<bdi>{text}</bdi>}
              choices={OWN_COSTS.map((id) => ({ value: id, label: w(`lists.ownCosts.${id}`) }))}
              value={cost}
              onChange={(value) => save({ n, cost: value as OwnAnswer["cost"] })}
            />
            {cost === "extra" && (
              <NumberInput
                small
                label={w("offer.ownPrice", { activity: text })}
                unit={w("form.unitEgp")}
                value={egp}
                range={LIMITS.egp}
                onChange={(price) =>
                  save({ n, cost: "extra", ...(price === undefined ? {} : { egp: price }) })
                }
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
