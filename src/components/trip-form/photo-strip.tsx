"use client";

import Image from "next/image";
import { mediaUrl } from "@/lib/trips/media-url";
import { boxWords, type PhotoBox } from "@/lib/trips/standard/lists";
import { useTripForm } from "./context";

/** The photos on the check page, small. `refused`: an admin sent it back. */
export function PhotoStrip({
  photos,
}: {
  photos: { id: string; path: string; box: PhotoBox; refused?: boolean }[];
}) {
  const { w } = useTripForm();
  if (photos.length === 0) return null;
  return (
    <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
      {photos.map((photo) => (
        <li
          key={photo.id}
          className={`relative aspect-[4/3] overflow-hidden rounded-control border-2 bg-bg ${photo.refused ? "border-danger" : "border-transparent"}`}
        >
          <Image
            src={mediaUrl(photo.path)}
            alt={w(`boxes.${boxWords(photo.box).key}.label`, boxWords(photo.box).values)}
            fill
            sizes="(min-width: 640px) 10rem, 30vw"
            className="object-cover"
          />
        </li>
      ))}
    </ul>
  );
}
