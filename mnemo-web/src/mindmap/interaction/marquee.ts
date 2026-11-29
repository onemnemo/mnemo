import type { Point } from "../model/scene"

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export function rectBetween(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

export function intersects(rect: Rect, box: Rect): boolean {
  return (
    rect.x < box.x + box.width &&
    box.x < rect.x + rect.width &&
    rect.y < box.y + box.height &&
    box.y < rect.y + rect.height
  )
}

export function elementsInRect<T extends { readonly id: string } & Rect>(
  rect: Rect,
  elements: readonly T[],
  boundsOf: (element: T) => Rect = (element) => element,
): string[] {
  const hits: string[] = []
  for (const element of elements) {
    if (intersects(rect, boundsOf(element))) {
      hits.push(element.id)
    }
  }
  return hits
}
