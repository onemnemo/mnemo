// Pixel constants for the overview board. The column count derives from the available width, cells
// stretch horizontally, and rows have a fixed height. The packing math lives in engine.ts.

import type { CSSProperties } from "react"

import type { WidgetPlacement } from "./engine"

/** Maximum number of columns (wide layout). Below this the board switches algorithm, not just size. */
export const MAX_COLUMNS = 4

/** Height of one grid row in pixels. Fixed, never intrinsic: content does not grow a row. */
export const ROW_HEIGHT = 180

/** Gap between cells in pixels, both axes. */
export const GAP = 14

/**
 * Stand-in width for a board that has not been measured yet. A ResizeObserver's first callback can
 * legitimately report 0, and laying that out as a 1-column board would collapse and then re-flow
 * the whole grid one frame later. The drag layer's cell-width guard uses it too.
 */
export const FALLBACK_WIDTH = 1040

/**
 * Responsive column count: 4 (wide) then 2 (medium) then 1 (narrow). The width is the board's own,
 * not the window's, so the 1040px board of a wide window still gets four columns.
 */
export function columnCountForWidth(width: number): number {
  if (width >= 720) return MAX_COLUMNS
  if (width >= 420) return 2
  return 1
}

/**
 * Usable width of one column, once the inter-column gaps are taken out.
 *
 * Shared because two callers need it and they were disagreeing: the layout pass subtracted the
 * gaps before dividing and the drag targeting divided the raw width. On a four-column board that
 * is 12px per column, so a drag begun before the first measure aimed at a grid wider than the one
 * being drawn and every column past the first landed short.
 */
export function cellWidthFor(boardWidth: number, columnCount: number): number {
  const columns = Math.max(1, columnCount)
  return Math.max(0, (boardWidth - (columns - 1) * GAP) / columns)
}

/** Pixel width of a tile spanning `columns` cells of `cellWidth`, gaps included. */
export function spanWidth(columns: number, cellWidth: number): number {
  return columns * cellWidth + (columns - 1) * GAP
}

/** Pixel height of a tile spanning `rows` rows, gaps included. */
export function spanHeight(rows: number): number {
  return rows * ROW_HEIGHT + (rows - 1) * GAP
}

/**
 * Absolute position and size of a placement on a board that declares `--overview-cell`, so the
 * column width stays in CSS.
 */
export function placementStyle(placement: WidgetPlacement): CSSProperties {
  const { column, row, columnSpan, rowSpan } = placement
  return {
    left: `calc(var(--overview-cell) * ${column} + ${column * GAP}px)`,
    top: row * (ROW_HEIGHT + GAP),
    width: `calc(var(--overview-cell) * ${columnSpan} + ${(columnSpan - 1) * GAP}px)`,
    height: spanHeight(rowSpan),
  }
}

/** The cell width a board gets before anything has measured it. */
export function fallbackCellWidth(columnCount: number): number {
  return cellWidthFor(FALLBACK_WIDTH, columnCount)
}
