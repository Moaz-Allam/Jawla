import Image from "next/image";
import type { ReactNode } from "react";
import { ButtonArrow, buttonClasses } from "@/components/ui/button";

// Spec 0013: the reference's location detail hero (read from its live page): the photo on one side,
// and a 700px ink panel (20px padding) with an inner panel (80px padding, 30px corners, dashed line)
// holding a 14px faint line, the 62px white name, a mark at the end (the reference's flag; here a
// logo or nothing), key and value rows with dividers, and a white button with a pink arrow. Used by
// the destination page and the agency profile.

export function DetailHero({
  id,
  kicker,
  title,
  mark,
  badge,
  rows,
  action,
  imageSrc,
}: {
  id: string;
  kicker?: ReactNode;
  /** The h1's content (the page sets its lang and dir). */
  title: ReactNode;
  mark?: ReactNode;
  /** Under the title, e.g. the Verified Provider mark. */
  badge?: ReactNode;
  rows: readonly (readonly [string, ReactNode])[];
  action?: { href: string; label: string };
  imageSrc: string;
}) {
  return (
    <section aria-labelledby={id} className="w-full pt-2.5">
      <div className="flex w-full flex-col lg:flex-row">
        <div className="relative min-h-80 w-full md:min-h-120 lg:min-h-166 lg:flex-1">
          <Image
            src={imageSrc}
            alt=""
            fill
            sizes="(min-width: 1024px) 50vw, 100vw"
            preload
            className="object-cover"
          />
        </div>
        <div className="flex w-full bg-ink p-2.5 md:p-5 lg:w-175 lg:shrink-0">
          <div className="flex w-full flex-col justify-between gap-12.5 rounded-card border border-dashed border-surface/20 p-7.5 md:p-12.5 lg:gap-25 lg:p-20">
            <div className="flex flex-col gap-12.5">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex min-w-0 flex-col gap-2">
                  {kicker && <p className="text-small text-ink-faint">{kicker}</p>}
                  <h1
                    id={id}
                    className="font-display text-section font-semibold tracking-display text-balance text-surface md:text-section-md xl:text-section-xl"
                  >
                    {title}
                  </h1>
                  {badge}
                </div>
                {mark}
              </div>
              {rows.length > 0 && (
                <dl className="flex flex-col gap-4 text-small">
                  {rows.map(([label, value], index) => (
                    <div
                      key={label}
                      className={`flex items-center justify-between gap-2.5 ${index ? "border-t border-dashed border-surface/20 pt-4" : ""}`}
                    >
                      <dt className="text-ink-faint">{label}</dt>
                      <dd className="text-end text-surface" dir="auto">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {action && (
              <a
                href={action.href}
                className={buttonClasses("light", "self-start", { arrow: true })}
              >
                {action.label}
                <ButtonArrow tone="blush" />
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
