"use client";

import type { ReactNode } from "react";
import { type GalleryItemView, MediaGallery } from "@/components/media/media-gallery";

export type { GalleryItemView };

/** The trip page's gallery (spec 0003 AC-12): the shared media gallery with the trip's defaults. */
export function TripGallery({
  items,
  title,
  emptyNote,
}: {
  items: GalleryItemView[];
  title: string;
  emptyNote?: ReactNode;
}) {
  return <MediaGallery items={items} title={title} emptyNote={emptyNote} />;
}
