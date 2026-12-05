import { Fragment } from "react";
import { legalSections, type LegalRun, type LegalVersion } from "@/lib/legal/content";

/** One run of legal text: plain text, bold, or a line break. Always escaped (rule 11). */
function Runs({ runs }: { runs: readonly LegalRun[] }) {
  return (
    <>
      {runs.map((run, index) =>
        run.text === "\n" ? (
          <br key={index} />
        ) : run.bold ? (
          <strong key={index} className="font-semibold">
            {run.text}
          </strong>
        ) : (
          <Fragment key={index}>{run.text}</Fragment>
        ),
      )}
    </>
  );
}

/** A legal document (terms, privacy) in the page language, as the owner wrote it. */
export function LegalDocument({ document }: { document: LegalVersion }) {
  const sections = legalSections(document.blocks);
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8 lg:px-6 lg:py-12">
      <h1 className="font-display text-section font-semibold tracking-display break-words text-ink md:text-section-md">
        {document.title}
      </h1>
      {sections.map((section, index) => {
        if (section.kind === "heading") {
          return section.level === 2 ? (
            <h2
              key={index}
              className="mt-6 font-display text-h3 font-semibold tracking-display text-ink md:text-h3-md"
            >
              <Runs runs={section.runs} />
            </h2>
          ) : (
            <h3 key={index} className="mt-2 text-body font-bold text-ink">
              <Runs runs={section.runs} />
            </h3>
          );
        }
        if (section.kind === "list") {
          return (
            <ul key={index} className="flex list-disc flex-col gap-1 ps-6 text-body text-ink">
              {section.items.map((runs, item) => (
                <li key={item}>
                  <Runs runs={runs} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index} className="text-body break-words text-ink">
            <Runs runs={section.runs} />
          </p>
        );
      })}
    </article>
  );
}
