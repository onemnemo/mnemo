/**
 * Where the block gutter's floating chrome row sits, as arithmetic rather than
 * layout. The row is drawn in a fixed layer, so nothing about its placement
 * falls out of the box model and every number here has to be worked out by
 * hand. Keeping it apart from the component is also the only way it can be
 * tested: jsdom lays nothing out, so a mounted check reports every rect as
 * zero and can say nothing at all about pixels.
 */

/**
 * How far left of the document the hover band and the chrome reach: the page's
 * own margin, which the document column pads out for exactly this. One number
 * for both, so the band always covers wherever the row can be drawn.
 */
const LANE_WIDTH = 56;

/** The row's own metrics: one button's box, the gap between two, and the gap it keeps off the text. */
const CHROME_BUTTON_SIZE = 22;
const CHROME_BUTTON_GAP = 2;
const CHROME_TEXT_GAP = 10;

/**
 * The add-below button and the grip. Every block draws the same row, and its
 * height is the button's plus the air that centres it against a line of text.
 */
const CHROME_WIDTH = 2 * CHROME_BUTTON_SIZE + CHROME_BUTTON_GAP;
export const CHROME_HEIGHT = 28;

/**
 * The leftmost x the chrome may be drawn at: the page's own margin and no
 * further. Shared with the hover band, which has to cover everywhere the row
 * can land or the chrome dies under the pointer that is reaching for it.
 */
export function chromeMinLeft(rootLeft: number): number {
  return rootLeft - LANE_WIDTH;
}

export interface ChromeRow {
  left: number;
  width: number;
  height: number;
  /** The row reaches into the document column, over a neighbouring cell's edge or a parent's indent. */
  overContent: boolean;
}

/** Where the chrome row sits beside a block, in viewport coordinates: left of its own edge, side by side. */
export function chromeRowGeometry(input: {
  blockLeft: number;
  rootLeft: number;
  /** Extra room to leave beside the block, for chrome of its own drawn there. */
  reserve?: number;
}): ChromeRow {
  const left = input.blockLeft - CHROME_WIDTH - CHROME_TEXT_GAP - (input.reserve ?? 0);
  return { left, width: CHROME_WIDTH, height: CHROME_HEIGHT, overContent: left + CHROME_WIDTH > input.rootLeft };
}

/** The tallest first line a row centres on. Past it the block has no line to speak of, so the row stays near its top. */
const LINE_CAP = CHROME_HEIGHT;

/** The first line of a block, in viewport coordinates: where its text (or its first drawn row) sits. */
export interface FirstLine {
  top: number;
  height: number;
}

/** A block with no line of its own: its top edge, as tall as one row at most. */
export function boxLine(rect: { top: number; height: number }): FirstLine {
  return { top: rect.top, height: Math.min(Math.max(rect.height, 0), LINE_CAP) };
}

/** The row's top edge when it is centred on a line. */
export function rowTopForLine(line: FirstLine, rowHeight: number): number {
  return line.top + (line.height - rowHeight) / 2;
}

/**
 * The row's top edge, or null when its block has scrolled out of the note.
 *
 * The row is drawn in a fixed layer, so no ancestor clips it: pinned straight to
 * the block's own top it follows that block up out of the note's scroller and
 * paints over the app chrome above it. Held inside the scroller instead, which
 * also keeps it reachable beside a block taller than the visible area, and
 * dropped entirely once the block itself is off screen, because a row parked
 * against the edge pointing at nothing is worse than no row.
 *
 * `rowTop` is where the row wants to be, which is its first line's centre and not
 * the block's top. It defaults to the block's top.
 */
export function chromeRowTop(input: {
  blockTop: number;
  blockBottom: number;
  rowHeight: number;
  clipTop: number;
  clipBottom: number;
  rowTop?: number;
}): number | null {
  const wanted = input.rowTop ?? input.blockTop;
  // A container with no room for one row has not been laid out yet (a pane that
  // has never been shown, a test with no layout at all). Clipping to it would
  // take the chrome away from every block in the document.
  if (input.clipBottom - input.clipTop < input.rowHeight) return wanted;
  if (input.blockBottom <= input.clipTop || input.blockTop >= input.clipBottom) return null;
  return Math.min(Math.max(wanted, input.clipTop), input.clipBottom - input.rowHeight);
}

/** The gap kept between the row and a splitter bar moved clear of it. */
const BAR_CLEARANCE = 4;
/** The tallest the bar grows (its drag height), so a bar placed clear of the row stays clear as it grows. */
export const SPLITTER_BAR_REACH = 56;
/** The shortest bar worth moving to. Below this the bar stays put and the row wins where they overlap. */
const BAR_MIN = 12;

export interface BarPlacement {
  /** The bar's centre, from the splitter's top. */
  y: number;
  /** The most the bar may grow to when the free part of the gap is shorter than it, else null. */
  height: number | null;
}

/** Where the bar goes when the row covers it: the roomier side of the row, shrunk to fit. Null to stay put. */
export function splitterBarY(input: {
  splitterTop: number;
  splitterHeight: number;
  rowTop: number;
  rowBottom: number;
}): BarPlacement | null {
  const middle = input.splitterHeight / 2;
  const half = SPLITTER_BAR_REACH / 2;
  const top = input.rowTop - input.splitterTop - BAR_CLEARANCE;
  const bottom = input.rowBottom - input.splitterTop + BAR_CLEARANCE;
  if (middle + half <= top || middle - half >= bottom) return null;
  const above = Math.max(0, top);
  const below = Math.max(0, input.splitterHeight - bottom);
  const useAbove = above >= below;
  const room = useAbove ? above : below;
  if (room < BAR_MIN) return null;
  const edge = useAbove ? top : bottom;
  if (room >= SPLITTER_BAR_REACH) return { y: useAbove ? edge - half : edge + half, height: null };
  return { y: useAbove ? edge - room / 2 : edge + room / 2, height: room };
}
