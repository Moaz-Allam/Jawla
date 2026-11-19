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
