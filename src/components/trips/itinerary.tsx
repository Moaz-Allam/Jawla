import { CalendarIcon, ChevronDownIcon } from "@/components/ui/icons";
import { groupItinerary } from "@/lib/trips/content";
import type { ItineraryStep } from "@/lib/trips/schemas";

// The itinerary as a timeline (spec 0003 AC-11): steps without a day first, then one collapsible
// group per day, open by default, steps in the order entered. `primary` dots on a `sand` line.

function Steps({ steps }: { steps: ItineraryStep[] }) {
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
          </p>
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
}: {
  steps: ItineraryStep[];
  dayLabel: (day: number) => string;
  emptyLabel: string;
}) {
  if (steps.length === 0) return <p className="text-body text-ink-muted">{emptyLabel}</p>;
  const { undated, days } = groupItinerary(steps);

  return (
    <div className="flex flex-col gap-5">
      {undated.length > 0 && <Steps steps={undated} />}
      {days.map(({ day, steps: daySteps }) => (
        <details key={day} open className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-body font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <CalendarIcon className="size-5 text-primary" />
            <span className="flex-1">{dayLabel(day)}</span>
            <ChevronDownIcon className="size-5 text-ink-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3 ms-2.5">
            <Steps steps={daySteps} />
          </div>
        </details>
      ))}
    </div>
  );
}
