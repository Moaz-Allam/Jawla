// Spec 0013: TEMPORARY stand-in photos from the Framer "Travelio" template export, kept by the owner
// "for now" (2026-11-30) in decorative slots: the home hero when no hero image is set, the photo
// strip, avatars, and the page heroes of About, Contact, and Destinations. They show places outside
// Egypt and strangers, so they never stand for a trip, an agency, or a traveller, and no text claims
// they do. Replace each with Leal's own photos before launch (gate G3), and confirm the template's
// license covers them until then. Real data (trip covers, destination images, agency logos) always
// wins over a stand-in.

const DIR = "/design/framer";

export const standIn = {
  hero: `${DIR}/hero.jpg`,
  step: `${DIR}/step.jpg`,
  spotlight: `${DIR}/spotlight.jpg`,
  worldMap: `${DIR}/world-map.png`,
  stampLeft: `${DIR}/stamp-left.png`,
  stampRight: `${DIR}/stamp-right.png`,
  clouds: [`${DIR}/cloud-1.png`, `${DIR}/cloud-2.png`],
  categories: [1, 2, 3, 4, 5].map((n) => `${DIR}/category-${n}.jpg`),
  tours: [1, 2, 3].map((n) => `${DIR}/tour-${n}.jpg`),
  cta: [1, 2, 3].map((n) => `${DIR}/cta-${n}.jpg`),
  avatars: [1, 2, 3, 4].map((n) => `${DIR}/avatar-${n}.jpg`),
  strip: [1, 2, 3, 4, 5, 6, 7].map((n) => `${DIR}/strip-${n}.jpg`),
} as const;
