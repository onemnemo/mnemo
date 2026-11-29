import type { CSSProperties } from "react"

import type { WidgetPlacement } from "./engine"

export const MAX_COLUMNS = 4

// Fixed. Content never grows a row.
export const ROW_HEIGHT = 180

export const GAP = 14

// The first ResizeObserver callback can report 0, so an unmeasured board needs a stand-in width.
export const FALLBACK_WIDTH = 1040

export function columnCountForWidth(width: number): number {
  if (width >= 720) return MAX_COLUMNS
  if (width >= 420) return 2
  return 1
}

// Shared by the layout pass and drag targeting. The two once disagreed on the gaps.
export function cellWidthFor(boardWidth: number, columnCount: number): number {
  const columns = Math.max(1, columnCount)
  return Math.max(0, (boardWidth - (columns - 1) * GAP) / columns)
}

export function spanWidth(columns: number, cellWidth: number): number {
  return columns * cellWidth + (columns - 1) * GAP
}

export function spanHeight(rows: number): number {
  return rows * ROW_HEIGHT + (rows - 1) * GAP
}

// Uses --overview-cell so the column width stays in CSS.
export function placementStyle(placement: WidgetPlacement): CSSProperties {
  const { column, row, columnSpan, rowSpan } = placement
  return {
    left: `calc(var(--overview-cell) * ${column} + ${column * GAP}px)`,
    top: row * (ROW_HEIGHT + GAP),
    width: `calc(var(--overview-cell) * ${columnSpan} + ${(columnSpan - 1) * GAP}px)`,
    height: spanHeight(rowSpan),
  }
}

export function fallbackCellWidth(columnCount: number): number {
  return cellWidthFor(FALLBACK_WIDTH, columnCount)
}
