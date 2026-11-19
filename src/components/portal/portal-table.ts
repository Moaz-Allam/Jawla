// Spec 0007 AC-14: portal tables. One markup for every width: from 640 pixels a plain table, below it
// each row is a stacked card whose cells show their column name (`data-label`) before the value, so a
// seat editor exists once per departure and nothing is rendered twice.

export const portalTable = {
  /** Around the table: a card from 640 pixels (scrolls sideways inside itself if it must). */
  frame: "sm:overflow-x-auto sm:rounded-card sm:bg-surface sm:shadow-card",
  table: "w-full text-start text-body max-sm:block",
  head: "border-b border-ink-muted/20 text-small text-ink-muted max-sm:sr-only",
  th: "px-3 py-3 text-start font-semibold",
  body: "max-sm:flex max-sm:flex-col max-sm:gap-3",
  row: "border-b border-ink-muted/10 align-top last:border-b-0 max-sm:block max-sm:rounded-card max-sm:border max-sm:border-ink-muted/15 max-sm:bg-surface max-sm:p-4 max-sm:shadow-card",
  /** A cell: label then value side by side on phones. */
  cell: "px-3 py-3 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:px-0 max-sm:py-1.5 max-sm:before:shrink-0 max-sm:before:text-small max-sm:before:font-semibold max-sm:before:text-ink-muted max-sm:before:content-[attr(data-label)]",
  /** A cell whose content needs the full width on phones (the seat editor): label above. */
  wideCell:
    "px-3 py-3 max-sm:block max-sm:px-0 max-sm:pt-3 max-sm:before:mb-1.5 max-sm:before:block max-sm:before:text-small max-sm:before:font-semibold max-sm:before:text-ink-muted max-sm:before:content-[attr(data-label)]",
  /** The row's title cell (trip or reference): no label on phones, shown as the card's heading. */
  titleCell: "px-3 py-3 font-semibold text-ink max-sm:block max-sm:px-0 max-sm:pt-0 max-sm:pb-2",
  number: "tabular-nums",
} as const;
