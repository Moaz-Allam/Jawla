import type { Metadata } from "next";

// Spec 0018 follow up (Ahrefs audit, 2026-12-07): a page with no photo of its own still shares a
// picture. The image is drawn at build time by src/app/share-image.png/route.tsx (the coral mark
// and the Leal wordmark, no Arabic text: the image renderer cannot shape it). Paths are relative; the locale layout's
// `metadataBase` makes them absolute.

export const SHARE_IMAGE = { path: "/share-image.png", width: 1200, height: 630 } as const;

export type PreviewImage = { url: string; width?: number; height?: number; alt?: string };

/** The page's own photo, else the branded share image (its alt text is the brand name). */
export function previewImage(own: PreviewImage | null, brandName: string): PreviewImage {
  return (
    own ?? {
      url: SHARE_IMAGE.path,
      width: SHARE_IMAGE.width,
      height: SHARE_IMAGE.height,
      alt: brandName,
    }
  );
}

/** A large picture card on X and similar sites, with the same image as Open Graph. */
export function twitterCard(image: PreviewImage): Metadata["twitter"] {
  return { card: "summary_large_image", images: [image.url] };
}
