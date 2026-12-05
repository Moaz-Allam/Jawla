"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { type GalleryItemView, GalleryViewer } from "@/components/media/media-gallery";
import { GalleryIcon, PlayIcon } from "@/components/ui/icons";
import { type CollageBlock, collageBlocks } from "@/lib/agencies/collage";

// The agency profile's header collage (owner 2026-12-05): every photo and video the agency shows,
// laid out in blocks that each fill a clean rectangle (`collageBlocks`). Phones show the first block
// and a "+N" on its last tile; from 1024px every block shows. Any tile, or the "Gallery" button, opens
// the shared full screen viewer at that item. Videos show their poster and never autoplay.

const ROW_ASPECT: Record<number, string> = {
  1: "aspect-[5/2]",
  2: "aspect-[5/2]",
  3: "aspect-[3/1]",
  4: "aspect-[4/1]",
};

function blockCount(block: CollageBlock): number {
  return block.kind === "feature" ? 5 : block.count;
}

/** Grid placement of the tile at `offset` inside its block. */
function tileClass(block: CollageBlock, offset: number): string {
  if (block.kind === "row") return "";
  if (offset === 0)
    return `col-span-2 row-span-2 row-start-1 ${block.mirrored ? "col-start-3" : "col-start-1"}`;
  return "";
}

export function AgencyCollage({
  items,
  title,
  label,
}: {
  items: GalleryItemView[];
  title: string;
  label: string;
}) {
  const t = useTranslations("trip.gallery");
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const total = items.length;
  const blocks = collageBlocks(total);
  const firstCount = blocks[0] ? blockCount(blocks[0]) : 0;
  const hiddenOnPhone = total - firstCount;

  function open(index: number, opener: HTMLElement) {
    openerRef.current = opener;
    setViewerIndex(index);
  }

  return (
    <div className="relative">
      <div
        role="list"
        aria-label={label}
        className="flex flex-col gap-1.5 overflow-hidden rounded-card"
      >
        {blocks.map((block, blockIndex) => {
          const count = blockCount(block);
          const grid =
            block.kind === "feature"
              ? "grid-cols-4 grid-rows-2 aspect-[3/2] lg:aspect-[2/1]"
              : `${ROW_ASPECT[count]} grid-rows-1`;
          return (
            <div
              key={block.start}
              className={`grid gap-1.5 ${grid} ${blockIndex > 0 ? "hidden lg:grid" : ""}`}
              style={
                block.kind === "row"
                  ? { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }
                  : undefined
              }
            >
              {Array.from({ length: count }, (_, offset) => {
                const index = block.start + offset;
                const item = items[index]!;
                const big = block.kind === "feature" && offset === 0;
                const lastOnPhone = blockIndex === 0 && offset === count - 1 && hiddenOnPhone > 0;
                return (
                  <div
                    key={item.id}
                    role="listitem"
                    className={`relative min-h-0 ${tileClass(block, offset)}`}
                  >
                    <button
                      type="button"
                      onClick={(event) => open(index, event.currentTarget)}
                      aria-label={
                        item.kind === "video"
                          ? item.alt
                          : `${item.alt}. ${t("openItem", { current: index + 1, total })}`
                      }
                      className="group absolute inset-0 block size-full overflow-hidden bg-muted focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-surface"
                    >
                      <Image
                        src={item.kind === "video" ? (item.posterSrc ?? item.src) : item.src}
                        alt=""
                        fill
                        sizes={
                          big || count <= 2
                            ? "(min-width: 1024px) 40vw, 100vw"
                            : "(min-width: 1024px) 20vw, 50vw"
                        }
                        preload={index === 0}
                        fetchPriority={index === 0 ? "high" : undefined}
                        className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
                      />
                      {item.kind === "video" && (
                        <span className="absolute inset-0 flex items-center justify-center">
                          <span
                            className={`flex items-center justify-center rounded-full bg-ink/70 text-surface ${big ? "size-16" : "size-11"}`}
                          >
                            <PlayIcon className={big ? "size-8" : "size-5"} />
                          </span>
                        </span>
                      )}
                      {lastOnPhone && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 flex items-center justify-center bg-ink/55 text-h3 font-semibold text-surface lg:hidden"
                        >
                          <span dir="ltr">+{hiddenOnPhone}</span>
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={(event) => open(0, event.currentTarget)}
        aria-label={t("openLabel", { count: total })}
        className={`absolute end-3 bottom-3 min-h-11 items-center gap-2 rounded-control bg-surface px-4 text-small font-semibold text-ink shadow-float hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${hiddenOnPhone > 0 ? "hidden lg:inline-flex" : "inline-flex"}`}
      >
        <GalleryIcon />
        {t("open")}
        <span className="text-ink-muted tabular-nums">{total}</span>
      </button>

      {viewerIndex !== null && (
        <GalleryViewer
          items={items}
          title={title}
          start={viewerIndex}
          onClose={() => {
            setViewerIndex(null);
            openerRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}
