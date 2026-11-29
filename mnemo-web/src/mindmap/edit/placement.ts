import { intersects } from "../interaction/marquee"
import type { Point } from "../model/scene"

export interface PlacedBox {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

const GAP_X = 72

const GAP_Y = 18

export function placeChild(
  parent: PlacedBox,
  grandparent: PlacedBox | null,
  siblings: readonly PlacedBox[],
  size: Size,
): Point {
  const direction = growthDirection(parent, grandparent)
  const x =
    direction > 0 ? parent.x + parent.width + GAP_X : parent.x - GAP_X - size.width

  if (siblings.length === 0) {
    return { x, y: Math.round(parent.y + parent.height / 2 - size.height / 2) }
  }

  let lowest = -Infinity
  for (const sibling of siblings) {
    lowest = Math.max(lowest, sibling.y + sibling.height)
  }
  return { x, y: Math.round(lowest + GAP_Y) }
}

function growthDirection(parent: PlacedBox, grandparent: PlacedBox | null): number {
  if (!grandparent) {
    return 1
  }
  const centre = parent.x + parent.width / 2
  const from = grandparent.x + grandparent.width / 2
  return centre < from ? -1 : 1
}

export function placeLoose(existing: readonly PlacedBox[]): Point {
  if (existing.length === 0) {
    return { x: 0, y: 0 }
  }
  let right = -Infinity
  let top = Infinity
  for (const box of existing) {
    right = Math.max(right, box.x + box.width)
    top = Math.min(top, box.y)
  }
  return { x: Math.round(right + GAP_X), y: Math.round(top) }
}

export function stepDownClear(boxes: readonly PlacedBox[], obstacles: readonly PlacedBox[]): number {
  if (boxes.length === 0) {
    return 0
  }
  let left = Infinity
  let right = -Infinity
  for (const box of boxes) {
    left = Math.min(left, box.x)
    right = Math.max(right, box.x + box.width)
  }
  const inColumn = obstacles.filter((other) => other.x < right && other.x + other.width > left)

  let dy = 0
  for (let pass = 0; pass <= boxes.length * inColumn.length; pass++) {
    let need = dy
    for (const box of boxes) {
      const moved = { ...box, y: box.y + dy }
      for (const other of inColumn) {
        if (intersects(moved, other)) {
          need = Math.max(need, other.y + other.height + GAP_Y - box.y)
        }
      }
    }
    if (need === dy) {
      break
    }
    dy = need
  }
  return Math.ceil(dy)
}

export { GAP_X as PLACEMENT_GAP_X, GAP_Y as PLACEMENT_GAP_Y }
