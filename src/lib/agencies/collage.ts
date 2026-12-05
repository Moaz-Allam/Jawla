// The agency profile's header collage (owner 2026-12-05: "all the images and videos the agency wants
// to show, in a very organised collage"). Items are cut into blocks that each fill a rectangle with no
// holes: a feature block (one large tile and four small ones, the large tile alternating sides) and
// rows of one to four equal tiles. The order of the items is kept, so the viewer's numbering matches.

export type CollageBlock =
  | { kind: "feature"; start: number; mirrored: boolean }
  | { kind: "row"; start: number; count: number };

/** Blocks for `total` items: feature, three, feature, three... and whatever is left as one row. */
export function collageBlocks(total: number): CollageBlock[] {
  const blocks: CollageBlock[] = [];
  let start = 0;
  let features = 0;
  while (start < total) {
    const remaining = total - start;
    const featureTurn = blocks.length % 2 === 0;
    if (featureTurn && remaining >= 5) {
      blocks.push({ kind: "feature", start, mirrored: features % 2 === 1 });
      features += 1;
      start += 5;
    } else {
      const count = featureTurn
        ? Math.min(remaining, 4)
        : remaining === 4
          ? 4
          : Math.min(remaining, 3);
      blocks.push({ kind: "row", start, count });
      start += count;
    }
  }
  return blocks;
}
