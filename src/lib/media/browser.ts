// Browser side media checks and processing for trip uploads (spec 0003 AC-5). Runs in the admin's
// browser before anything is uploaded: photos are shrunk to 2400 pixels on the long edge and
// re-encoded as JPEG (which also drops location and other metadata); videos must be MP4 that this
// browser can play, at most 60 seconds, and get a JPEG poster from an early frame.

export const PHOTO_PICK_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_PICK_MAX_BYTES = 15 * 1024 * 1024;
export const PHOTO_MAX_EDGE = 2400;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const VIDEO_TYPE = "video/mp4";
export const VIDEO_MAX_BYTES = 25 * 1024 * 1024;
export const VIDEO_MAX_SECONDS = 60;
export const POSTER_MAX_EDGE = 1280;
export const POSTER_MAX_BYTES = 1024 * 1024;

export type MediaProblem =
  | "unsupported_photo"
  | "photo_too_big"
  | "photo_unreadable"
  | "unsupported_video"
  | "video_too_big"
  | "video_too_long"
  | "video_unreadable";

export class MediaError extends Error {
  constructor(readonly problem: MediaProblem) {
    super(problem);
  }
}

/** Checks a picked photo before any work: type (HEIC and others refused) and size. */
export function checkPhoto(file: { type: string; size: number }): MediaProblem | null {
  if (!(PHOTO_PICK_TYPES as readonly string[]).includes(file.type)) return "unsupported_photo";
  if (file.size > PHOTO_PICK_MAX_BYTES) return "photo_too_big";
  return null;
}

export function checkVideo(file: { type: string; size: number }): MediaProblem | null {
  if (file.type !== VIDEO_TYPE) return "unsupported_video";
  if (file.size > VIDEO_MAX_BYTES) return "video_too_big";
  return null;
}

/** The size that fits `maxEdge` on the long edge, never enlarged. */
export function fitWithin(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))),
      "image/jpeg",
      quality,
    ),
  );
}

async function encodeUnder(canvas: HTMLCanvasElement, maxBytes: number): Promise<Blob | null> {
  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const blob = await toJpeg(canvas, quality);
    if (blob.size <= maxBytes) return blob;
  }
  return null;
}

function canvasFor(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new MediaError("photo_unreadable");
  return [canvas, context];
}

export type ShrunkPhoto = { blob: Blob; width: number; height: number };

/** Shrinks to `maxEdge` on the long edge (trip photos 2400; hero 2000, destinations 1600). */
export async function shrinkPhoto(
  file: File,
  maxEdge: number = PHOTO_MAX_EDGE,
): Promise<ShrunkPhoto> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new MediaError("photo_unreadable");
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, maxEdge);
  const [canvas, context] = canvasFor(width, height);
  // JPEG has no transparency: transparent PNG and WebP areas become white, not black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await encodeUnder(canvas, PHOTO_MAX_BYTES);
  if (!blob) throw new MediaError("photo_too_big");
  return { blob, width, height };
}

// ------------------------------------------------------------------------------ logos (spec 0006 AC-7)

export const LOGO_PICK_MAX_BYTES = 2 * 1024 * 1024;
export const LOGO_MAX_EDGE = 512;
/** The stored file's limit, the one the database guard enforces. */
export const LOGO_MAX_BYTES = 1024 * 1024;

export type LogoProblem =
  "unsupported_logo" | "logo_too_big" | "logo_unreadable" | "logo_too_large";

export class LogoError extends Error {
  constructor(readonly problem: LogoProblem) {
    super(problem);
  }
}

/** Checks a picked logo before any work: JPEG, PNG, or WebP (never SVG), at most 2 MB. */
export function checkLogo(file: { type: string; size: number }): LogoProblem | null {
  if (!(PHOTO_PICK_TYPES as readonly string[]).includes(file.type)) return "unsupported_logo";
  if (file.size > LOGO_PICK_MAX_BYTES) return "logo_too_big";
  return null;
}

export type LogoType = "image/jpeg" | "image/png" | "image/webp";

/**
 * The format to keep: JPEG for an opaque logo, the picked PNG or WebP when it has transparency (a
 * transparent JPEG cannot exist, so that case is PNG).
 */
export function logoTypeFor(pickedType: string, transparent: boolean): LogoType {
  if (!transparent) return "image/jpeg";
  return pickedType === "image/webp" ? "image/webp" : "image/png";
}

/** Null when this browser cannot encode the type (Safari answers WebP requests with PNG). */
function encodeAs(
  canvas: HTMLCanvasElement,
  type: LogoType,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) =>
    canvas.toBlob((blob) => resolve(blob && blob.type === type ? blob : null), type, quality),
  );
}

function hasTransparency(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
): boolean {
  const { data } = context.getImageData(0, 0, width, height);
  for (let index = 3; index < data.length; index += 4) {
    if ((data[index] ?? 255) < 255) return true;
  }
  return false;
}

export type ShrunkLogo = { blob: Blob; contentType: LogoType };

/**
 * Shrinks a logo to 512 pixels on the long edge. Opaque logos become JPEG; transparent ones stay PNG
 * or WebP. A result over 1 MiB is encoded as WebP instead, and refused when even that is too big.
 */
export async function shrinkLogo(file: File): Promise<ShrunkLogo> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new LogoError("logo_unreadable");
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height, LOGO_MAX_EDGE);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new LogoError("logo_unreadable");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const keep = logoTypeFor(file.type, hasTransparency(context, width, height));
  const attempts: [LogoType, number | undefined][] =
    keep === "image/png"
      ? [["image/png", undefined]]
      : keep === "image/webp"
        ? [["image/webp", 0.9]]
        : [
            ["image/jpeg", 0.9],
            ["image/jpeg", 0.8],
          ];
  for (const quality of [0.85, 0.7, 0.5]) attempts.push(["image/webp", quality]);

  for (const [type, quality] of attempts) {
    const blob = await encodeAs(canvas, type, quality);
    if (blob && blob.size <= LOGO_MAX_BYTES) return { blob, contentType: type };
  }
  throw new LogoError("logo_too_large");
}

function waitFor(target: HTMLVideoElement, event: string, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => done(new MediaError("video_unreadable")), timeoutMs);
    const onEvent = () => done(null);
    const onError = () => done(new MediaError("video_unreadable"));
    function done(error: Error | null) {
      window.clearTimeout(timer);
      target.removeEventListener(event, onEvent);
      target.removeEventListener("error", onError);
      if (error) reject(error);
      else resolve();
    }
    target.addEventListener(event, onEvent, { once: true });
    target.addEventListener("error", onError, { once: true });
  });
}

export type ReadVideo = { width: number; height: number; duration: number; poster: Blob };

/** Reads a picked MP4 in this browser; a video it cannot decode is refused (AC-5). */
export async function readVideo(file: File): Promise<ReadVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    const loaded = waitFor(video, "loadeddata");
    video.src = url;
    await loaded;
    const { videoWidth, videoHeight, duration } = video;
    if (!videoWidth || !videoHeight || !Number.isFinite(duration)) {
      throw new MediaError("video_unreadable");
    }
    if (duration > VIDEO_MAX_SECONDS) throw new MediaError("video_too_long");

    const seeked = waitFor(video, "seeked");
    video.currentTime = Math.min(1, duration / 2);
    await seeked;
    const size = fitWithin(videoWidth, videoHeight, POSTER_MAX_EDGE);
    const [canvas, context] = canvasFor(size.width, size.height);
    context.drawImage(video, 0, 0, size.width, size.height);
    const poster = await encodeUnder(canvas, POSTER_MAX_BYTES);
    if (!poster) throw new MediaError("video_unreadable");
    return { width: videoWidth, height: videoHeight, duration, poster };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}
