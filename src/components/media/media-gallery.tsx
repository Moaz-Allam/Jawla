"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ChevronEndIcon,
  ChevronStartIcon,
  CloseIcon,
  GalleryIcon,
  PlayIcon,
} from "@/components/ui/icons";

// Media gallery for trips (spec 0003 AC-12) and agencies (spec 0006 AC-9). One set of tiles: a full
// width swipe carousel on phones (CSS scroll snap, counter and "Gallery" button) and a mosaic from
// 1024px (one large photo and a 2 by 2 grid, adapting to fewer items). Tapping a tile or "Gallery"
// opens a full screen viewer: a native modal dialog (focus stays inside, Escape closes) with arrows
// that flip in Arabic, a counter, and thumbnails on desktop. Videos show their poster and download
// nothing until played; never autoplay.

export type GalleryItemView = {
  id: string;
  kind: "photo" | "video";
  src: string;
  posterSrc: string | null;
  width: number;
  height: number;
  alt: string;
};

const MOSAIC_MAX = 5;

/** Mosaic placement per tile on desktop, by how many tiles there are (AC-12). */
function mosaicClass(index: number, count: number): string {
  if (index >= MOSAIC_MAX) return "lg:hidden";
  if (count === 1) return "lg:col-span-4 lg:row-span-2";
  if (count === 2) return "lg:col-span-2 lg:row-span-2";
  if (index === 0) return "lg:col-span-2 lg:row-span-2";
  if (count === 3) return "lg:col-span-2";
  if (count === 4) return index === 1 ? "lg:col-span-2" : "";
  return "";
}

function mosaicSizes(index: number, count: number): string {
  const tileWidth =
    count === 1
      ? "1200px"
      : index === 0 || count === 2 || count === 3 || (count === 4 && index === 1)
        ? "600px"
        : "300px";
  return `(min-width: 1024px) ${tileWidth}, 100vw`;
}

/** Index of the slide nearest the start of a horizontal scroller, in either direction. */
function slideIndex(track: HTMLElement): number {
  const width = track.clientWidth || 1;
  return Math.round(Math.abs(track.scrollLeft) / width);
}

function scrollToSlide(track: HTMLElement | null, index: number, smooth: boolean) {
  const slide = track?.children[index] as HTMLElement | undefined;
  slide?.scrollIntoView({
    behavior: smooth ? "smooth" : "instant",
    block: "nearest",
    inline: "start",
  });
}

export function MediaGallery({
  items,
  title,
  emptyNote,
  label,
  overlay = "sheet",
  preloadFirst = false,
}: {
  items: GalleryItemView[];
  title: string;
  /** Shown inside the neutral empty block (the admin preview's "Missing: photos"). */
  emptyNote?: ReactNode;
  /** The tiles' accessible name; the trip page's "Photos and videos of this trip" by default. */
  label?: string;
  /**
   * Phone counter and button position: `sheet` leaves room for the trip page's sheet that overlaps
   * the gallery's bottom edge; `flush` sits them near the edge (the agency page).
   */
  overlay?: "sheet" | "flush";
  /**
   * The first tile is the page's largest image above the fold (the trip page, where the gallery
   * leads since spec 0019 AC-7): preload it with high priority; every other tile loads lazily.
   */
  preloadFirst?: boolean;
}) {
  const t = useTranslations("trip.gallery");
  const trackRef = useRef<HTMLUListElement>(null);
  const [current, setCurrent] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const total = items.length;

  const onScroll = useCallback(() => {
    if (trackRef.current) setCurrent(slideIndex(trackRef.current));
  }, []);

  function open(index: number, opener: HTMLElement) {
    openerRef.current = opener;
    setViewerIndex(index);
  }

  if (total === 0) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center bg-muted text-ink-muted lg:aspect-[12/5] lg:rounded-card">
        <div className="flex flex-col items-center gap-3">
          <p className="flex items-center gap-2 text-body">
            <GalleryIcon />
            {t("empty")}
          </p>
          {emptyNote}
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <ul
        ref={trackRef}
        onScroll={onScroll}
        aria-label={label ?? t("label")}
        className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:grid lg:aspect-[12/5] lg:grid-cols-4 lg:grid-rows-2 lg:gap-1 lg:overflow-hidden lg:rounded-card [&::-webkit-scrollbar]:hidden"
      >
        {items.map((item, index) => {
          const isLastTile = index === Math.min(total, MOSAIC_MAX) - 1;
          return (
            <li
              key={item.id}
              className={`relative aspect-[4/3] w-full shrink-0 snap-start lg:aspect-auto ${mosaicClass(index, total)}`}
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
                  sizes={mosaicSizes(index, total)}
                  // Spec 0018 AC-18 and spec 0019 AC-7: one preload per page, the first tile when the
                  // gallery leads the page; the rest load lazily.
                  preload={preloadFirst && index === 0}
                  fetchPriority={preloadFirst && index === 0 ? "high" : undefined}
                  className="object-cover transition-transform duration-300 motion-safe:lg:group-hover:scale-[1.02]"
                />
                {item.kind === "video" && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex size-16 items-center justify-center rounded-full bg-ink/70 text-surface">
                      <PlayIcon className="size-8" />
                    </span>
                  </span>
                )}
              </button>
              {isLastTile && (
                <button
                  type="button"
                  onClick={(event) => open(0, event.currentTarget)}
                  aria-label={t("openLabel", { count: total })}
                  className="absolute end-3 bottom-3 hidden min-h-11 items-center gap-2 rounded-control bg-surface px-4 text-small font-semibold text-ink shadow-float hover:bg-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:inline-flex"
                >
                  <GalleryIcon />
                  {t("open")}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* Phone overlay: counter at the bottom start, "Gallery" at the bottom end, above the sheet.
          Only the text is left to right ("1 / 3"): a `dir` on the pill itself would turn its
          logical start into the left on Arabic pages, under the "Gallery" button. */}
      <p
        aria-hidden="true"
        className={`pointer-events-none absolute start-4 ${overlay === "sheet" ? "bottom-8" : "bottom-4"} rounded-full bg-ink/70 px-3 py-1 text-small font-semibold text-surface tabular-nums lg:hidden`}
      >
        <span dir="ltr">{t("counter", { current: current + 1, total })}</span>
      </p>
      <button
        type="button"
        onClick={(event) => open(current, event.currentTarget)}
        aria-label={t("openLabel", { count: total })}
        className={`absolute end-4 ${overlay === "sheet" ? "bottom-7" : "bottom-3"} inline-flex min-h-11 items-center gap-2 rounded-control bg-ink/70 px-3 text-small font-semibold text-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface lg:hidden`}
      >
        <GalleryIcon />
        {t("open")}
      </button>

      {viewerIndex !== null && (
        <GalleryViewer
          items={items}
          title={title}
          start={viewerIndex}
          onClose={(last) => {
            setViewerIndex(null);
            scrollToSlide(trackRef.current, last, false);
            openerRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

export function GalleryViewer({
  items,
  title,
  start,
  onClose,
}: {
  items: GalleryItemView[];
  title: string;
  start: number;
  onClose: (last: number) => void;
}) {
  const t = useTranslations("trip.gallery");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const trackRef = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(start);
  const total = items.length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    scrollToSlide(trackRef.current, start, false);
    return () => dialog.close();
  }, [start]);

  const go = useCallback(
    (next: number) => {
      const clamped = Math.max(0, Math.min(total - 1, next));
      setIndex(clamped);
      scrollToSlide(trackRef.current, clamped, true);
    },
    [total],
  );

  // A tap on the dark area around the item (not the item or a control) closes the viewer.
  // Close the modal dialog before unmounting: while it is open the page is inert, so focus can only
  // return to the opener after the dialog has closed (AC-12).
  function close() {
    dialogRef.current?.close();
    onClose(index);
  }

  function closeOnBackdrop(event: MouseEvent<HTMLElement>) {
    if (event.target === event.currentTarget) close();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    // Arrow keys follow the reading direction: in Arabic, left means next.
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const forward = (event.key === "ArrowRight") !== rtl;
    event.preventDefault();
    go(index + (forward ? 1 : -1));
  }

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("viewer")}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={closeOnBackdrop}
      onKeyDown={onKeyDown}
      className="m-0 h-dvh max-h-none w-dvw max-w-none bg-ink/85 p-0 text-surface backdrop:bg-ink/85"
    >
      <div className="flex h-full flex-col" onClick={closeOnBackdrop}>
        <div
          className="flex items-center justify-between gap-4 px-4 py-3"
          onClick={closeOnBackdrop}
        >
          <p className="text-small font-semibold tabular-nums" aria-live="polite" dir="ltr">
            {t("counter", { current: index + 1, total })}
          </p>
          <button
            type="button"
            onClick={close}
            aria-label={t("close")}
            className="inline-flex size-11 items-center justify-center rounded-full hover:bg-surface/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
            autoFocus
          >
            <CloseIcon className="size-7" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          <ul
            ref={trackRef}
            onScroll={(event) => setIndex(slideIndex(event.currentTarget))}
            className="flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {items.map((item, position) => (
              <li
                key={item.id}
                className="relative flex size-full shrink-0 snap-start items-center justify-center px-2 lg:px-20"
                onClick={closeOnBackdrop}
              >
                {item.kind === "photo" ? (
                  <Image
                    src={item.src}
                    alt={item.alt}
                    width={item.width}
                    height={item.height}
                    sizes="100vw"
                    loading="lazy"
                    className="h-auto max-h-full w-auto max-w-full object-contain"
                  />
                ) : (
                  <video
                    src={position === index ? item.src : undefined}
                    poster={item.posterSrc ?? undefined}
                    controls
                    playsInline
                    preload="none"
                    aria-label={item.alt}
                    className="max-h-full max-w-full"
                  >
                    {t("videoUnsupported")}
                  </video>
                )}
              </li>
            ))}
          </ul>
          {total > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(index - 1)}
                disabled={index === 0}
                aria-label={t("previous")}
                className="absolute start-2 top-1/2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink shadow-float hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface disabled:opacity-0 lg:start-6"
              >
                <ChevronStartIcon className="size-6" />
              </button>
              <button
                type="button"
                onClick={() => go(index + 1)}
                disabled={index === total - 1}
                aria-label={t("next")}
                className="absolute end-2 top-1/2 inline-flex size-12 -translate-y-1/2 items-center justify-center rounded-full bg-surface/90 text-ink shadow-float hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface disabled:opacity-0 lg:end-6"
              >
                <ChevronEndIcon className="size-6" />
              </button>
            </>
          )}
        </div>

        <p className="px-4 pt-2 text-center text-small text-surface/80" lang="en" dir="auto">
          {items[index]?.kind === "photo" ? items[index]?.alt : title}
        </p>
        <ul
          aria-label={t("thumbnails")}
          className="hidden justify-center gap-2 overflow-x-auto px-4 py-4 lg:flex"
        >
          {items.map((item, position) => (
            <li key={item.id} className="shrink-0">
              <button
                type="button"
                onClick={() => go(position)}
                aria-label={t("showItem", { current: position + 1 })}
                aria-current={position === index || undefined}
                className={`relative block h-14 w-20 overflow-hidden rounded-field outline-offset-2 focus-visible:outline-2 focus-visible:outline-surface ${
                  position === index ? "ring-2 ring-surface" : "opacity-70 hover:opacity-100"
                }`}
              >
                <Image
                  src={item.kind === "video" ? (item.posterSrc ?? item.src) : item.src}
                  alt=""
                  fill
                  sizes="80px"
                  className="object-cover"
                />
                {item.kind === "video" && (
                  <span className="absolute inset-0 flex items-center justify-center bg-ink/30">
                    <PlayIcon className="size-5" />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
