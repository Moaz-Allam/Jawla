"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Facts, Meeting, PaidLines, Plan, Sentences } from "@/components/trips/standard-parts";
import { offerTotal } from "@/lib/custom-trips/offer-rules";
import { formatEgp } from "@/lib/trips/format";
import { compose } from "@/lib/trips/standard/compose";
import { type Chapter, withoutUnasked } from "@/lib/trips/standard/questions";
import { useTripForm } from "./context";

/** A part of the page as travelers will read it, written from the answers so far. */
export function PagePreview({ chapter }: { chapter: Exclude<Chapter, "photos"> }) {
  const { answers, options, locale, w } = useTripForm();
  const t = useTranslations("trip.standard");
  const tPrice = useTranslations("trip.price");
  const asked = withoutUnasked(answers, options);
  const page = compose(asked, options, locale, w);
  const total = options.offer ? offerTotal(options.offer, asked) : null;

  const parts: Record<typeof chapter, ReactNode[]> = {
    basics: [
      page.title && (
        <p key="title" className="text-h3 font-bold text-primary">
          {page.title}
        </p>
      ),
      page.summary && (
        <p key="summary" className="text-body text-ink">
          {page.summary}
        </p>
      ),
    ],
    group: [
      page.people && (
        <Facts key="group" page={{ ...page, languages: null, ages: null, effort: null }} />
      ),
    ],
    fit: [
      (page.languages || page.ages || page.effort) && (
        <Facts key="fit" page={{ ...page, people: null }} />
      ),
      page.goodFor.length > 0 && (
        <Part key="goodFor" title={t("goodFor")}>
          <Sentences lines={page.goodFor} icon="check" />
        </Part>
      ),
      page.notSuitable.length > 0 && (
        <Part key="notSuitable" title={t("notSuitable")}>
          <Sentences lines={page.notSuitable} icon="cross" />
        </Part>
      ),
    ],
    plan: [
      page.plan.some((step) => step.duration || step.extras.length > 0 || step.ticket) && (
        <Part key="plan" title={t("plan")}>
          <Plan steps={page.plan} />
        </Part>
      ),
      (answers.stops?.length ?? 0) > 0 && page.highlights.length > 0 && (
        <Part key="highlights" title={t("highlights")}>
          <Sentences lines={page.highlights} icon="check" />
        </Part>
      ),
    ],
    travel: [(page.meeting || page.transport) && <Meeting key="meeting" page={page} />],
    included: [
      page.included.length > 0 && (
        <Part key="included" title={t("included")}>
          <Sentences lines={page.included} icon="check" />
        </Part>
      ),
      page.notIncluded.length > 0 && (
        <Part key="notIncluded" title={t("notIncluded")}>
          <PaidLines lines={page.notIncluded} />
        </Part>
      ),
    ],
    prepare: [
      page.bring.length > 0 && (
        <Part key="bring" title={t("bring")}>
          <Sentences lines={page.bring} icon="check" />
        </Part>
      ),
      page.notAllowed.length > 0 && (
        <Part key="notAllowed" title={t("notAllowed")}>
          <Sentences lines={page.notAllowed} icon="cross" />
        </Part>
      ),
      page.know.length > 0 && (
        <Part key="know" title={t("know")}>
          <Sentences lines={page.know} icon="info" />
        </Part>
      ),
    ],
    price: [
      asked.price !== undefined && (
        <p key="price" className="text-body text-ink">
          <strong className="text-h3 text-primary" dir="ltr">
            {formatEgp(asked.price * 100, locale)}
          </strong>{" "}
          {tPrice(asked.childPrice === undefined ? "perPerson" : "perAdult")}
        </p>
      ),
      asked.childPrice !== undefined && asked.childMaxAge !== undefined && (
        <p key="child" className="text-body text-ink">
          {tPrice("childLine", {
            price: formatEgp(asked.childPrice * 100, locale),
            age: String(asked.childMaxAge),
          })}
        </p>
      ),
      total !== null && (
        <p key="total" className="text-body font-semibold text-ink">
          {w("offer.total", { total: formatEgp(total * 100, locale) })}
        </p>
      ),
    ],
  };
  const drawn = parts[chapter].filter(Boolean);
  return drawn.length > 0 ? (
    <div className="flex flex-col gap-5">{drawn}</div>
  ) : (
    <p className="text-body text-ink-muted">{w("form.previewEmpty")}</p>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-small font-semibold text-ink-muted">{title}</p>
      {children}
    </div>
  );
}
