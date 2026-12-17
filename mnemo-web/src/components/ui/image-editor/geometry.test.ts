import { describe, expect, it } from "vitest"

import {
  clamp,
  fitCropToContainer,
  isWholeCrop,
  type ImageCrop,
} from "./geometry"
import { fitRect, toImageCrop } from "./frame"

const wholeCrop = (ratio: number): ImageCrop => ({ x: 0, y: 0, w: 1, h: 1, aspect: ratio })

function near(actual: number, expected: number, tolerance = 1e-9): void {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance)
}

describe("clamp", () => {
  it("holds a value inside the range", () => {
    expect(clamp(5, 0, 1)).toBe(1)
    expect(clamp(-5, 0, 1)).toBe(0)
    expect(clamp(0.25, 0, 1)).toBe(0.25)
  })
})

describe("isWholeCrop", () => {
  it("is true for the frame the crop dialog starts a free crop with", () => {
    expect(isWholeCrop(toImageCrop(fitRect(1.6, null), 1.6))).toBe(true)
  })

  it("is true for wholeCrop itself", () => {
    expect(isWholeCrop(wholeCrop(1.6))).toBe(true)
  })

  it("is false once either edge has shrunk", () => {
    expect(isWholeCrop(toImageCrop(fitRect(2, 1), 2))).toBe(false)
    expect(isWholeCrop(toImageCrop(fitRect(0.5, 1), 0.5))).toBe(false)
    expect(isWholeCrop({ x: 0, y: 0, w: 1, h: 0.999999, aspect: 1 })).toBe(false)
  })
})

describe("fitCropToContainer", () => {
  const natural = { width: 400, height: 200 }

  it("covers a container narrower than the crop window", () => {
    const crop: ImageCrop = { x: 0.25, y: 0, w: 0.5, h: 1, aspect: 1 }
    expect(fitCropToContainer(crop, { width: 300, height: 100 }, natural)).toEqual({
      width: 600,
      height: 300,
      left: -150,
      top: -100,
    })
  })

  it("covers a container taller than the crop window", () => {
    const crop: ImageCrop = { x: 0.25, y: 0, w: 0.5, h: 1, aspect: 1 }
    expect(fitCropToContainer(crop, { width: 100, height: 300 }, natural)).toEqual({
      width: 600,
      height: 300,
      left: -250,
      top: 0,
    })
  })

  it("centres the window it was given, not the picture", () => {
    const crop: ImageCrop = { x: 0.1, y: 0.2, w: 0.4, h: 0.2, aspect: 2 }
    expect(fitCropToContainer(crop, { width: 600, height: 200 }, { width: 1000, height: 1000 })).toEqual({
      width: 1500,
      height: 1500,
      left: -150,
      top: -350,
    })
  })

  it("falls back to plain cover for an uncropped source", () => {
    expect(fitCropToContainer(wholeCrop(2), { width: 100, height: 100 }, natural)).toEqual({
      width: 200,
      height: 100,
      left: -50,
      top: 0,
    })
  })

  it("lays the window edge to edge when the shapes already agree", () => {
    const crop: ImageCrop = { x: 0.25, y: 0, w: 0.5, h: 1, aspect: 1 }
    expect(fitCropToContainer(crop, { width: 200, height: 200 }, natural)).toEqual({
      width: 400,
      height: 200,
      left: -100,
      top: 0,
    })
  })

  it("takes the window's real shape from the natural size, not from the stored aspect", () => {
    const crop: ImageCrop = { x: 0, y: 0, w: 1, h: 1, aspect: 1 }
    const layout = fitCropToContainer(crop, { width: 100, height: 100 }, natural)
    near(layout.width / layout.height, 2)
  })

  it("uses the stored aspect when the natural size is not known yet", () => {
    const crop: ImageCrop = { x: 0, y: 0, w: 1, h: 1, aspect: 2 }
    const layout = fitCropToContainer(crop, { width: 100, height: 100 }, { width: 0, height: 0 })
    near(layout.width / layout.height, 2)
  })

  it("answers zero for a container that has not been measured", () => {
    const crop = wholeCrop(2)
    expect(fitCropToContainer(crop, { width: 0, height: 120 }, natural)).toEqual({
      width: 0,
      height: 0,
      left: 0,
      top: 0,
    })
    expect(fitCropToContainer(crop, { width: 120, height: 0 }, natural)).toEqual({
      width: 0,
      height: 0,
      left: 0,
      top: 0,
    })
  })

  it("survives a degenerate window without dividing by zero", () => {
    const crop: ImageCrop = { x: 0, y: 0, w: 0, h: 0, aspect: 1 }
    const layout = fitCropToContainer(crop, { width: 100, height: 100 }, natural)
    expect(Number.isFinite(layout.width)).toBe(true)
    expect(Number.isFinite(layout.height)).toBe(true)
    expect(Number.isFinite(layout.left)).toBe(true)
    expect(Number.isFinite(layout.top)).toBe(true)
  })

  it("always covers the container it was handed", () => {
    const crops: ImageCrop[] = [
      wholeCrop(2),
      { x: 0.25, y: 0, w: 0.5, h: 1, aspect: 1 },
      { x: 0.1, y: 0.1, w: 0.3, h: 0.6, aspect: 1 },
      { x: 0, y: 0.4, w: 1, h: 0.25, aspect: 8 },
    ]
    const containers = [
      { width: 300, height: 70 },
      { width: 900, height: 70 },
      { width: 120, height: 400 },
      { width: 200, height: 200 },
    ]

    for (const crop of crops) {
      for (const container of containers) {
        const layout = fitCropToContainer(crop, container, natural)
        const windowW = layout.width * crop.w
        const windowH = layout.height * crop.h
        expect(windowW).toBeGreaterThanOrEqual(container.width - 1e-9)
        expect(windowH).toBeGreaterThanOrEqual(container.height - 1e-9)

        const windowLeft = layout.left + crop.x * layout.width
        const windowTop = layout.top + crop.y * layout.height
        near(windowLeft + windowW / 2, container.width / 2, 1e-9)
        near(windowTop + windowH / 2, container.height / 2, 1e-9)
      }
    }
  })
})
