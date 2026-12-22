// One stored photo or video as the admin media managers read it (spec 0003 AC-5, spec 0006 AC-8):
// trip media and agency media share the shape and the rules.
export type MediaRow = {
  id: string;
  kind: "photo" | "video";
  storage_path: string;
  poster_path: string | null;
  position: number;
  width: number;
  height: number;
  caption: string | null;
  created_at: string;
};

/** Whose media a manager edits. */
export type MediaOwner = { kind: "trip"; id: string } | { kind: "agency"; id: string };

/**
 * One signed upload (spec 0027): the browser PUTs the file to `url` with exactly these headers; the
 * storage refuses any other type or size.
 */
export type UploadTicket = { path: string; url: string; headers: Record<string, string> };

/** A prepared media upload: the file, plus a video's poster. */
export type PreparedUpload = { file: UploadTicket; poster: UploadTicket | null };
