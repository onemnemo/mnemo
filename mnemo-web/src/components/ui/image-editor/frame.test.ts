import { describe, expect, it } from "vitest"

import { fitRect, fromImageCrop, moveRect, reshape, resizeRect, shapeOf, toImageCrop, WHOLE, type Rect } from "./frame"

function inside(rect: Rect): void {
  expect(rect.x).toBeGreaterThanOrEqual(0)
  expect(rect.y).toBeGreaterThanOrEqual(0)
  expect(rect.x + rect.w).toBeLessThanOrEqual(1 + 1e-12)
  expect(rect.y + rect.h).toBeLessThanOrEqual(1 + 1e-12)
}

describe("the crop frame", () => {
  it("starts free on the whole picture", () => {
    expect(fitRect(2, null)).toEqual(WHOLE)
  })

  it("fits a fixed shape as large as the picture allows, centred", () => {
    const square = fitRect(2, 1)
    expect(square.w).toBeCloseTo(0.5, 12)
    expect(square.h).toBe(1)
    expect(square.x).toBeCloseTo(0.25, 12)
    expect(shapeOf(square, 2)).toBeCloseTo(1, 12)

    const wide = fitRect(1, 16 / 9)
    expect(wide.w).toBe(1)
    expect(shapeOf(wide, 1)).toBeCloseTo(16 / 9, 12)
  })

  it("keeps the centre when the shape changes and stays inside the picture", () => {
    const start: Rect = { x: 0.6, y: 0.1, w: 0.3, h: 0.5 }
    const next = reshape(start, 1.5, 16 / 9)
    expect(shapeOf(next, 1.5)).toBeCloseTo(16 / 9, 12)
    expect(next.x + next.w / 2).toBeCloseTo(0.75, 12)
    inside(next)
    expect(reshape(start, 1.5, null)).toBe(start)
  })

  it("stops a move at the picture's edges", () => {
    const moved = moveRect({ x: 0.5, y: 0.5, w: 0.4, h: 0.4 }, 0.5, -0.9)
    expect(moved).toEqual({ x: 0.6, y: 0, w: 0.4, h: 0.4 })
  })

  it("drags one edge of a free frame and leaves the others", () => {
    const start: Rect = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }
    const east = resizeRect(start, "e", 0.1, 0.3, 1, null)
    expect([east.x, east.y, east.h]).toEqual([0.2, 0.2, 0.5])
    expect(east.w).toBeCloseTo(0.6, 12)
    const corner = resizeRect(start, "nw", -0.5, -0.5, 1, null)
    expect(corner.x).toBe(0)
    expect(corner.y).toBe(0)
    inside(corner)
  })

  it("never shrinks a free frame past its smallest size, even when dragged over itself", () => {
    const flipped = resizeRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, "w", 0.9, 0, 1, null)
    expect(flipped.w).toBeCloseTo(0.05, 12)
    expect(flipped.x + flipped.w).toBeCloseTo(0.7, 12)
  })

  it("holds a fixed shape from the opposite corner and keeps it inside the picture", () => {
    const start = fitRect(2, 1)
    const shrunk = resizeRect(start, "se", -0.2, 0, 2, 1)
    expect(shrunk.w).toBeCloseTo(0.3, 12)
    expect(shapeOf(shrunk, 2)).toBeCloseTo(1, 12)
    expect(shrunk.x).toBeCloseTo(start.x, 12)
    expect(shrunk.y).toBeCloseTo(start.y, 12)

    const grown = resizeRect(shrunk, "se", 1, 1, 2, 1)
    expect(grown.w).toBeGreaterThan(shrunk.w)
    expect(shapeOf(grown, 2)).toBeCloseTo(1, 12)
    inside(grown)
  })

  it("turns into the stored crop and back", () => {
    const rect: Rect = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    const crop = toImageCrop(rect, 2)
    expect(crop.aspect).toBeCloseTo(1.5, 12)
    expect(fromImageCrop(crop)).toEqual(rect)
  })

  it("pulls a stored crop that reaches past the picture back inside it", () => {
    inside(fromImageCrop({ x: 0.9, y: -0.2, w: 0.5, h: 0.5, aspect: 1 }))
  })
})
