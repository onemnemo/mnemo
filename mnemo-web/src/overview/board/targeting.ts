/**
 * Pointer position to a place in the board's order. Pure so the drag layer has nothing to reason
 * about beyond the rects the board is showing.
 */

import { fallbackCellWidth } from "../layout/metrics"

/** A pointer position in board coordinates. */
export interface Point {
  x: number
  y: number
}

/** A tile's box in board coordinates. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const holds = (rect: Rect, point: Point) =>
  point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height

/** Where in the on-screen reading order the held tile belongs, given the pointer. `rects` follow that order. */
export function insertionIndexAt(pointer: Point, rects: readonly Rect[], current: number): number {
  const slot = rects[current]
  if (slot === undefined || holds(slot, pointer)) return current

  const top = Math.min(...rects.map((rect) => rect.y))
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height))
  if (pointer.y >= bottom) return rects.length - 1
  if (pointer.y < top) return 0

  const hit = rects.findIndex((rect, index) => index !== current && holds(rect, pointer))
  if (hit < 0) return current

  const target = rects[hit]
  const sameRow = target.y < slot.y + slot.height && slot.y < target.y + target.height
  const centre = sameRow ? target.x + target.width / 2 : target.y + target.height / 2
  const at = sameRow ? pointer.x : pointer.y
  const past = hit > current ? at > centre : at < centre
  if (!past) return current
  if (sameRow) return hit

  const row = rects.flatMap((other, index) => (index !== current && Math.abs(other.y - target.y) < 1 ? [index] : []))
  return hit > current ? Math.max(...row.filter((index) => index > current)) : Math.min(...row.filter((index) => index < current))
}

/**
 * Cell width to measure against, given the last width the board measured. A drag can begin before
 * the first layout pass has recorded one, and the fallback substitutes for it rather than dividing
 * by zero. It has to be the SAME fallback the layout pass uses, or the drag reads a grid that is
 * not the one on screen.
 */
export function resolveCellWidth(lastCellWidth: number, columnCount: number): number {
  if (lastCellWidth > 0) return lastCellWidth
  return fallbackCellWidth(columnCount)
}
