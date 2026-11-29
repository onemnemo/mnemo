import { fallbackCellWidth } from "../layout/metrics"

export interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const holds = (rect: Rect, point: Point) =>
  point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height

// The rects are in on-screen reading order.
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

// A drag can start before the first layout pass. The fallback must match the layout pass or the drag reads a different grid.
export function resolveCellWidth(lastCellWidth: number, columnCount: number): number {
  if (lastCellWidth > 0) return lastCellWidth
  return fallbackCellWidth(columnCount)
}
