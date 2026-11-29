// jsdom lays nothing out so the geometry is kept apart and tested here.

const LANE_WIDTH = 56;

const CHROME_BUTTON_SIZE = 22;
const CHROME_BUTTON_GAP = 2;
const CHROME_TEXT_GAP = 10;

const CHROME_WIDTH = 2 * CHROME_BUTTON_SIZE + CHROME_BUTTON_GAP;
export const CHROME_HEIGHT = 28;

export function chromeMinLeft(rootLeft: number): number {
  return rootLeft - LANE_WIDTH;
}

export interface ChromeRow {
  left: number;
  width: number;
  height: number;
  overContent: boolean;
}

export function chromeRowGeometry(input: {
  blockLeft: number;
  rootLeft: number;
  reserve?: number;
}): ChromeRow {
  const left = input.blockLeft - CHROME_WIDTH - CHROME_TEXT_GAP - (input.reserve ?? 0);
  return { left, width: CHROME_WIDTH, height: CHROME_HEIGHT, overContent: left + CHROME_WIDTH > input.rootLeft };
}

const LINE_CAP = CHROME_HEIGHT;

export interface FirstLine {
  top: number;
  height: number;
}

export function boxLine(rect: { top: number; height: number }): FirstLine {
  return { top: rect.top, height: Math.min(Math.max(rect.height, 0), LINE_CAP) };
}

export function rowTopForLine(line: FirstLine, rowHeight: number): number {
  return line.top + (line.height - rowHeight) / 2;
}

/** The row is kept inside the note's scroller so it stays reachable beside a block taller than the view. */
export function chromeRowTop(input: {
  blockTop: number;
  blockBottom: number;
  rowHeight: number;
  clipTop: number;
  clipBottom: number;
  rowTop?: number;
}): number | null {
  const wanted = input.rowTop ?? input.blockTop;
  // A container with no room for one row has not been laid out yet. Clipping to it would hide the chrome.
  if (input.clipBottom - input.clipTop < input.rowHeight) return wanted;
  if (input.blockBottom <= input.clipTop || input.blockTop >= input.clipBottom) return null;
  return Math.min(Math.max(wanted, input.clipTop), input.clipBottom - input.rowHeight);
}

const BAR_CLEARANCE = 4;
export const SPLITTER_BAR_REACH = 56;
const BAR_MIN = 12;

export interface BarPlacement {
  y: number;
  height: number | null;
}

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
