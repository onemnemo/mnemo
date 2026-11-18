/**
 * The shape a block selection paints: one wash for a run, with rounded corners only at its two
 * ends.
 *
 * A selection of whole blocks is an answer about structure, so it has to be drawn as structure:
 * constant edges, a shape wider than any line inside it, and no ragged word-shaped boxes. Left to
 * the blocks' own boxes the bands would stop at each block's border and leave the leading between
 * them showing, so a band's edge between two selected blocks is the midpoint of the space between
 * them, and stacked blocks of the same width merge into one band with no seam.
 *
 * Rects come in viewport space and in document order. Two rects that overlap vertically are side
 * by side (the cells of a two-column row), and there is no gap between them to divide: each keeps
 * its own padded edge.
 */

export interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface Band {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  /** Whether the top corners are rounded, which they are unless the band continues from one above. */
  readonly roundTop: boolean;
  readonly roundBottom: boolean;
}

/** How far a band sits proud of the block at the ends of a run. Tight to the glyph box reads as a bug. */
const PAD = 2;
/**
 * How far a band reaches past the text column. The shape has to be wider than
 * any line it covers or it still reads as a highlighted sentence.
 */
const BLEED = 6;

/** Whether `b` starts below `a` ends, i.e. the two are stacked rather than side by side. */
function stacked(a: Rect, b: Rect): boolean {
  return b.top >= a.bottom;
}

/**
 * Bands for `rects`, which must be in document order.
 *
 * `contiguous(i)` says whether the block at `i` and the one at `i + 1` are
 * neighbours in the document: only then does the space between them belong to
 * the selection and get divided. A gap in the selection keeps both padded
 * edges, so two separate runs never look like one.
 */
export function selectionBands(
  rects: readonly Rect[],
  contiguous: (index: number) => boolean,
): Band[] {
  const bands: Band[] = [];
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    const previous = i > 0 ? rects[i - 1] : null;
    const next = i + 1 < rects.length ? rects[i + 1] : null;

    const joinedAbove = previous !== null && contiguous(i - 1) && stacked(previous, rect);
    const joinedBelow = next !== null && contiguous(i) && stacked(rect, next);

    const top = joinedAbove ? (previous.bottom + rect.top) / 2 : rect.top - PAD;
    const bottom = joinedBelow ? (rect.bottom + next.top) / 2 : rect.bottom + PAD;

    const band: Band = {
      top,
      height: Math.max(0, bottom - top),
      left: rect.left - BLEED,
      width: Math.max(0, rect.right - rect.left + BLEED * 2),
      roundTop: !joinedAbove,
      roundBottom: !joinedBelow,
    };
    const last = bands[bands.length - 1];
    if (last && !last.roundBottom && !band.roundTop && last.left === band.left && last.width === band.width) {
      bands[bands.length - 1] = {
        ...last,
        height: band.top + band.height - last.top,
        roundBottom: band.roundBottom,
      };
    } else {
      bands.push(band);
    }
  }
  return bands;
}
