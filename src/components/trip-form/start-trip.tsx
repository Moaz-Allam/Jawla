"use client";

import { useLocale } from "next-intl";
import { useId, useMemo, useState, useTransition } from "react";
import { useActionError } from "@/app/[locale]/(staff)/admin/use-action-error";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { useHydrated } from "@/components/ui/use-hydrated";
import { brand } from "@/config/brand";
import { useRouter } from "@/i18n/navigation";
import type { AppLocale } from "@/i18n/routing";
import { createStandardTrip } from "@/lib/trips/standard/actions";
import { type TripFormMessages, wordsOver } from "@/lib/trips/standard/words";

type Named = { value: string; label: string };

/** Starts a trip from its destination alone, or from the answers of a trip the agency already has. */
export function StartTrip({
  messages,
  destinations,
  agencies = [],
  trips = [],
  editPath,
}: {
  messages: TripFormMessages;
  destinations: Named[];
  /** Admins pick the agency; an agency login has none to pick. */
  agencies?: Named[];
  trips?: Named[];
  /** Where the form of a new trip is. */
  editPath: "portal" | "admin";
}) {
  const locale = useLocale() as AppLocale;
  const w = useMemo(() => {
    const words = wordsOver(messages, locale);
    return (key: string, values?: Record<string, string>) =>
      words(`start.${key}`, { brand: brand.name[locale], ...values });
  }, [messages, locale]);
  const message = useActionError();
  const router = useRouter();
  const ready = useHydrated();
  const id = useId();
  const [destination, setDestination] = useState("");
  const [agencyId, setAgencyId] = useState("");
  const [starting, setStarting] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const forAdmin = editPath === "admin";

  const start = (at: string, input: Parameters<typeof createStandardTrip>[0]) => {
    setStarting(at);
    setFailure(null);
    startTransition(async () => {
      const result = await createStandardTrip(input);
      if (!result.ok) {
        setFailure(message(result.code));
        return;
      }
      router.push(
        forAdmin ? `/admin/trips/${result.data.id}` : `/portal/trips/${result.data.id}/edit`,
      );
    });
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {failure && <Notice tone="error">{failure}</Notice>}
      <section className="flex flex-col items-start gap-5 rounded-card bg-surface p-5 shadow-card md:p-6">
        {forAdmin && (
          <SelectField
            id={`${id}-agency`}
            name="agency"
            label={w("agency")}
            value={agencyId}
            onChange={(event) => setAgencyId(event.target.value)}
          >
            <option value="" />
            {agencies.map((agency) => (
              <option key={agency.value} value={agency.value}>
                {agency.label}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          id={`${id}-destination`}
          name="destination"
          label={w("destination")}
          hint={w("destinationHint")}
          value={destination}
          onChange={(event) => setDestination(event.target.value)}
        >
          <option value="" />
          {destinations.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </SelectField>
        <Button
          disabled={!ready || pending || destination === "" || (forAdmin && agencyId === "")}
          pending={pending && starting === "new"}
          onClick={() => start("new", forAdmin ? { destination, agencyId } : { destination })}
        >
          {w("begin")}
        </Button>
      </section>

      {trips.length > 0 && (
        <section
          aria-labelledby={`${id}-copy`}
          className="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-card md:p-6"
        >
          <h2 id={`${id}-copy`} className="text-h3 font-bold text-ink">
            {w("copyTitle")}
          </h2>
          <p className="text-body text-ink-muted">{w("copyIntro")}</p>
          <ul className="divide-y divide-ink-muted/15">
            {trips.map((trip) => (
              <li key={trip.value} className="flex items-center justify-between gap-4 py-3">
                <span dir="auto" className="min-w-0 text-body font-semibold text-ink">
                  {trip.label}
                </span>
                <Button
                  variant="secondary"
                  className="shrink-0"
                  aria-label={w("copyTrip", { trip: trip.label })}
                  disabled={!ready || pending}
                  pending={pending && starting === trip.value}
                  onClick={() => start(trip.value, { copyOf: trip.value })}
                >
                  {w("copy")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
