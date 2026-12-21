import "server-only";
import { revalidatePath } from "next/cache";

// Customer pages, the sitemap, and the search suggestions are cached (owner 2026-12-17: Vercel's free plan has 4 hours of
// function CPU a month): rebuilt at most hourly, and at once by this call after any staff change to
// what they show (trips, photos, departures, agencies, verification, site content, reviews).

export function revalidatePublicPages(): void {
  revalidatePath("/[locale]", "layout");
  revalidatePath("/sitemap.xml");
  revalidatePath("/api/search/suggestions");
}

/**
 * After a payment confirms a booking: trip pages list only dates with seats left, so a cached page
 * could still list a date that just sold out. Holds check seats in the database anyway (rule 1);
 * this keeps the list honest. Never throws: some callers render a page, where Next refuses
 * revalidation, and the hourly rebuild covers those.
 */
export function revalidateTripPages(): void {
  try {
    revalidatePath("/[locale]/trips/[slug]", "page");
  } catch {
    // Called during a render (the payment return page's lookup): left to the hourly rebuild.
  }
}
