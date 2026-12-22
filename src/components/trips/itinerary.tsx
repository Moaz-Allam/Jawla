import { CalendarIcon, ChevronDownIcon } from "@/components/ui/icons";
import { groupItinerary } from "@/lib/trips/content";
import type { ItineraryStep } from "@/lib/trips/schemas";

// The itinerary as a timeline (spec 0003 AC-11): steps without a day first, then one collapsible
// group per day, open by default, steps in the order entered. `primary` dots on a `sand` line.

/** Spec 0025: how an optional activity reads, in the page's language. */
export type OptionalLabels = {
  lang: string;
  badge: string;
  /** "EGP 350 per person, paid on the day" for an optional step with a price. */
  price: (amountPiasters: number) => string;
};

function Steps({ steps, optional }: { steps: ItineraryStep[]; optional: OptionalLabels }) {
  return (
    <ol className="relative flex flex-col gap-4 border-s-2 border-sand ps-5" lang="en" dir="auto">
      {steps.map((step, index) => (
        <li key={index} className="relative">
          <span
            aria-hidden="true"
            className="absolute -start-[1.6875rem] top-1.5 size-3 rounded-full border-2 border-surface bg-primary"
          />
          <p className="text-body font-semibold text-ink">
            {step.time && (
              <>
                <time dir="ltr">{step.time}</time>
                <span aria-hidden="true" className="mx-1.5 text-ink-muted">
                  •
                </span>
              </>
            )}
            {step.title}
            {step.optional && (
              <span
                lang={optional.lang}
                dir="auto"
                className="ms-2 inline-flex rounded-pill bg-butter px-2.5 py-0.5 align-middle text-small font-semibold text-ink"
              >
                {optional.badge}
              </span>
            )}
          </p>
          {step.optional && step.amount_piasters !== undefined && (
            <p lang={optional.lang} dir="auto" className="mt-1 text-small font-semibold text-ink">
              {optional.price(step.amount_piasters)}
            </p>
          )}
          {step.details && (
            <p className="mt-1 text-small whitespace-pre-line text-ink-muted">{step.details}</p>
          )}
        </li>
      ))}
    </ol>
  );
}

export function Itinerary({
  steps,
  dayLabel,
  emptyLabel,
  optional,
}: {
  steps: ItineraryStep[];
  dayLabel: (day: number) => string;
  emptyLabel: string;
  optional: OptionalLabels;
}) {
  if (steps.length === 0) return <p className="text-body text-ink-muted">{emptyLabel}</p>;
  const { undated, days } = groupItinerary(steps);

  return (
    <div className="flex flex-col gap-5">
      {undated.length > 0 && <Steps steps={undated} optional={optional} />}
      {days.map(({ day, steps: daySteps }) => (
        <details key={day} open className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <CalendarIcon className="size-5 text-primary" />
            <span className="flex-1">{dayLabel(day)}</span>
            <ChevronDownIcon className="size-5 text-ink-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 ms-2.5">
            <Steps steps={daySteps} optional={optional} />
          </div>
        </details>
      ))}
    </div>
  );
}
