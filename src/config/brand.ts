// Brand (owner 2026-10-10: "Leal", domain leal.world; the same Latin name on Arabic pages). Change
// the name here and every page follows. Never hardcode it elsewhere. The logo (owner's file, 2026-10-12) is
// <Logo> in src/components/brand/logo.tsx plus the icon files in src/app/. Other user-facing text lives in
// messages/*.json.
export const brand = {
  name: { en: "Leal", ar: "Leal" },
  /** The site's only host (spec 0018), as people read it: shown on the share image. */
  domain: "leal.world",
  /**
   * Leal's own social profiles, as full URLs, for the home page's structured data (`sameAs`, spec
   * 0018 AC-1). None yet (owner, 2026-12-06): an empty list writes no `sameAs`. Never an agency's.
   */
  sameAs: [] as readonly string[],
} as const;
