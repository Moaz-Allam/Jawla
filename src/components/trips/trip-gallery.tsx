"use client";

import type { ReactNode } from "react";
import { type GalleryItemView, MediaGallery } from "@/components/media/media-gallery";

export type { GalleryItemView };

/**
 * The trip page's gallery (spec 0003 AC-12): the shared media gallery with the trip's defaults. Since
 * spec 0019 AC-7 it leads the page (the collage at the top), so its first tile is the preload and
 * the phone counter sits near the edge.
 */
export function TripGallery({
  items,
  title,
  emptyNote,
}: {
  items: GalleryItemView[];
  title: string;
  emptyNote?: ReactNode;
}) {
  return (
    <MediaGallery items={items} title={title} emptyNote={emptyNote} overlay="flush" preloadFirst />
  );
}
