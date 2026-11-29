import { PEEK_CANVAS_STRIP, PEEK_MIN_WIDTH } from "./store"

// The canvas strip is all or nothing so the panel never becomes a sliver.
export function overlayWidth(row: number, width: number): number {
  if (row === 0) return width

  if (row - PEEK_CANVAS_STRIP >= PEEK_MIN_WIDTH) return Math.min(width, row - PEEK_CANVAS_STRIP)

  return row
}
