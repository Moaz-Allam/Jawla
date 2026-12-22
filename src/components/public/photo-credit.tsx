import { useTranslations } from "next-intl";
import type { PhotoCredit as Credit } from "@/lib/discovery/listing";

/**
 * Spec 0026: the credit an openly licensed photo asks for (author and licence), in small text over
 * the photo's corner. With `linked`, the text links to the photo's source page; inside a card that
 * is itself a link, it stays plain text (a link cannot hold a link). The text is the admin's plain
 * text, rendered escaped (rule 11); the link is https only (database check).
 */
export function PhotoCredit({
  credit,
  linked = false,
  className = "",
}: {
  credit: Credit | null;
  linked?: boolean;
  /** Placement over the photo, e.g. `absolute end-3 top-3`. */
  className?: string;
}) {
  const t = useTranslations("discovery.photoCredit");
  if (!credit) return null;
  const text = t("label", { credit: credit.text });
  const classes = `max-w-[80%] truncate rounded-pill bg-ink/55 px-2.5 py-0.5 text-small text-surface/90 ${className}`;
  if (linked && credit.url) {
    return (
      <a
        href={credit.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        dir="auto"
        title={text}
        className={`${classes} underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface`}
      >
        {text}
      </a>
    );
  }
  return (
    <span dir="auto" title={text} className={classes}>
      {text}
    </span>
  );
}
