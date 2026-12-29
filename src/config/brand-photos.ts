// The owner's own photos of Sinai (iPhone and underwater camera, their "meet sinai" folder, owner
// 2026-12-29), cropped for the site with the camera data removed. They replaced
// every template photo (spec 0013's stand-ins). Decorative page photos only: a destination or an agency
// without a photo of its own shows a plain brand colour, never one of these (rule 2: a Sinai photo on a
// Luxor card would mislead).

const DIR = "/images/egypt";

export const brandPhotos = {
  aboutHero: `${DIR}/village.jpg`,
  aboutWho: [`${DIR}/tent.jpg`, `${DIR}/window.jpg`],
  aboutCta: `${DIR}/sunset.jpg`,
  contactHero: `${DIR}/blue-door.jpg`,
  /** The lists' heroes while no trip, agency, or destination has a photo; Compare's always. */
  tripsHero: `${DIR}/reef.jpg`,
  destinationsHero: `${DIR}/sea-mountains.jpg`,
  agenciesHero: `${DIR}/blue-houses.jpg`,
  compareHero: `${DIR}/beach-shade.jpg`,
  destinationsCta: `${DIR}/night-door.jpg`,
  /** The WhatsApp band's three small cards. */
  supportFan: ["hut", "sea", "sunflower"].map((name) => `${DIR}/strip-${name}.jpg`),
  footer: `${DIR}/boats.jpg`,
  /** The numbers band's four small circles. */
  dots: ["sunflower", "fire", "wheel", "door"].map((name) => `${DIR}/dot-${name}.jpg`),
  /** The numbers band's photo row. */
  strip: ["hut", "sea", "shells", "reef", "lamp", "sunflower", "shade"].map(
    (name) => `${DIR}/strip-${name}.jpg`,
  ),
} as const;
