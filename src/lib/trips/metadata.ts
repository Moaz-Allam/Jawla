import type { Metadata } from "next";
import type { AppLocale } from "@/i18n/routing";
import { previewImage, twitterCard } from "@/lib/seo/share-image";
import { localePath } from "@/lib/site";

// Search and share metadata for a public trip page (spec 0003 AC-13). Paths are relative; the
// locale layout's `metadataBase` makes them absolute.

export function tripPath(slug: string, locale: AppLocale): string {
  return localePath(locale, `/trips/${slug}`);
}

export type TripMetadataInput = {
  title: string;
  summary: string | null;
  slug: string;
  locale: AppLocale;
  brandName: string;
  /**
   * The cover resized to 1200 pixels wide (and its height), or null when the trip has no photo (it
   * then shares the branded image, spec 0018 follow up).
   */
  ogImage: { url: string; height: number } | null;
};

export function tripMetadata(input: TripMetadataInput): Metadata {
  const en = tripPath(input.slug, "en");
  const ar = tripPath(input.slug, "ar");
  const own = input.locale === "ar" ? ar : en;
  const description = input.summary ?? undefined;
  const image = previewImage(
    input.ogImage ? { url: input.ogImage.url, width: 1200, height: input.ogImage.height } : null,
    input.brandName,
  );
  return {
    title: { absolute: `${input.title} | ${input.brandName}` },
    description,
    alternates: {
      canonical: own,
      languages: { en, ar, "x-default": en },
    },
    openGraph: {
      type: "website",
      url: own,
      siteName: input.brandName,
      title: input.title,
      description,
      locale: input.locale === "ar" ? "ar_EG" : "en_US",
      images: [image],
    },
    twitter: twitterCard(image),
    robots: { index: true, follow: true },
  };
}

/** The first (1x) candidate of a `srcSet`: for a fixed `width`, that is the image at that width. */
export function firstSrcSetUrl(srcSet: string | undefined): string | null {
  const first = srcSet?.split(", ")[0]?.trim().split(" ")[0];
  return first ? first : null;
}
