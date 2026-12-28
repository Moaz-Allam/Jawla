import type { ActionResult } from "@/lib/actions/result";
import {
  checkPhoto,
  checkVideo,
  MediaError,
  type MediaProblem,
  readVideo,
  shrinkPhoto,
  VIDEO_TYPE,
} from "./browser";
import { discardUploads } from "./actions";
import type { PreparedUpload } from "./types";
import { putUpload } from "./upload";

// Sends one picked photo or video from the browser (spec 0003 AC-5, spec 0027): check it, shrink it or
// take a poster, reserve a signed upload, PUT the file, then record it. The media managers and the
// trip form pass their own server actions.

export type SentMedia = {
  kind: "photo" | "video";
  path: string;
  posterPath?: string | null;
  width: number;
  height: number;
};
export type SendActions = {
  prepare: (
    kind: "photo" | "video",
    contentType: string,
    byteSize: number,
    posterBytes?: number,
  ) => Promise<ActionResult<PreparedUpload>>;
  add: (media: SentMedia) => Promise<ActionResult<{ id: string }>>;
  /** One more rule for the shrunk photo: the refusal's code, or null. */
  refuse?: (size: { width: number; height: number }) => string | null;
};
/** `problem`: the browser refused the file. `code`: the server or the upload did. */
export type SendResult =
  { ok: true } | { ok: false; problem: MediaProblem } | { ok: false; code: string };

/** Hands back uploads the browser could not finish; the server removes only unused files. */
async function discard(paths: string[]) {
  await discardUploads({ paths }).catch(() => undefined);
}

export async function sendPhoto(actions: SendActions, file: File): Promise<SendResult> {
  const problem = checkPhoto(file);
  if (problem) return { ok: false, problem };
  let shrunk;
  try {
    shrunk = await shrinkPhoto(file);
  } catch (error) {
    return error instanceof MediaError
      ? { ok: false, problem: error.problem }
      : { ok: false, code: "upload_failed" };
  }
  const { width, height, blob } = shrunk;
  const code = actions.refuse?.({ width, height });
  if (code) return { ok: false, code };
  const prepared = await actions.prepare("photo", "image/jpeg", blob.size);
  if (!prepared.ok) return prepared;
  const upload = prepared.data.file;
  if (!(await putUpload(upload, blob))) {
    await discard([upload.path]);
    return { ok: false, code: "upload_failed" };
  }
  const added = await actions.add({ kind: "photo", path: upload.path, width, height });
  return added.ok ? { ok: true } : added;
}

export async function sendVideo(actions: SendActions, file: File): Promise<SendResult> {
  const problem = checkVideo(file);
  if (problem) return { ok: false, problem };
  let read;
  try {
    read = await readVideo(file);
  } catch (error) {
    return error instanceof MediaError
      ? { ok: false, problem: error.problem }
      : { ok: false, code: "upload_failed" };
  }
  const prepared = await actions.prepare("video", VIDEO_TYPE, file.size, read.poster.size);
  if (!prepared.ok) return prepared;
  const { file: video, poster } = prepared.data;
  if (!poster) {
    await discard([video.path]);
    return { ok: false, code: "unexpected" };
  }
  // The small poster first, so both uploads start well within the 5 minutes their URLs live.
  if (!(await putUpload(poster, read.poster)) || !(await putUpload(video, file))) {
    await discard([video.path, poster.path]);
    return { ok: false, code: "upload_failed" };
  }
  const added = await actions.add({
    kind: "video",
    path: video.path,
    posterPath: poster.path,
    width: read.width,
    height: read.height,
  });
  return added.ok ? { ok: true } : added;
}
