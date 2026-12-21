// Spec 0013 round 4, AC-23: the shared frame of every browse page body (trips, a destination,
// agencies, compare), right under the compact page hero, so each list starts at the same place.
export const BROWSE_BODY =
  "mx-auto flex w-full max-w-[91.25rem] flex-col gap-7.5 px-5 pt-10 pb-16 md:gap-10 md:px-7.5 xl:pt-16";

// The one search field shape on browse pages (trips, agencies): a muted pill with the icon at the
// start and the primary button at the end.
export const SEARCH_PILL = "relative flex items-center gap-2 rounded-pill bg-muted p-1.5 ps-4";
export const SEARCH_INPUT =
  "min-h-11 w-full min-w-0 rounded-pill bg-transparent px-2 text-body text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary";
