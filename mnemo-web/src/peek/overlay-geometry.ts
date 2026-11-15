import { PEEK_CANVAS_STRIP, PEEK_MIN_WIDTH } from "./store"

/**
 * How wide an overlaying peek is in its row.
 *
 * The strip of canvas an overlay leaves showing is all or nothing: a ribbon a few pixels
 * wide is the outcome the strip exists to prevent, so once the row cannot hold the panel
 * and a strip, the panel takes the whole row. A row narrower than the panel's minimum is
 * taken whole too. Before the row is measured, the stored width stands.
 */
export function overlayWidth(row: number, width: number): number {
  if (row === 0) return width

  if (row - PEEK_CANVAS_STRIP >= PEEK_MIN_WIDTH) return Math.min(width, row - PEEK_CANVAS_STRIP)

  return Math.min(Math.max(row, PEEK_MIN_WIDTH), row)
}
