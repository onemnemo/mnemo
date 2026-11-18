import { describe, expect, it } from "vitest"

import {
  KEY_STEP,
  MAX_ZOOM,
  MIN_ZOOM,
  anchoredScrollLeft,
  anchoredScrollTop,
  clampZoom,
  keyZoom,
  wheelZoom,
  zoomState,
} from "./pdf-zoom"

describe("zoom limits", () => {
  it("clamps to the minimum and maximum", () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM)
    expect(clampZoom(99)).toBe(MAX_ZOOM)
    expect(clampZoom(1.5)).toBe(1.5)
  })

  it("never wheels past either limit", () => {
    let zoom = 1
    for (let i = 0; i < 100; i++) zoom = wheelZoom(zoom, -60)
    expect(zoom).toBe(MAX_ZOOM)
    for (let i = 0; i < 200; i++) zoom = wheelZoom(zoom, 60)
    expect(zoom).toBe(MIN_ZOOM)
  })

  it("zooms in on a negative wheel and out on a positive one", () => {
    expect(wheelZoom(1, -20)).toBeGreaterThan(1)
    expect(wheelZoom(1, 20)).toBeLessThan(1)
  })
})

describe("Fit and 100% state", () => {
  it("names the state the buttons show", () => {
    expect(zoomState("fit", 0.4)).toBe("fit")
    expect(zoomState(1, 1)).toBe("full")
    expect(zoomState(1.7, 1.7)).toBe("custom")
  })
})

describe("keyboard zoom", () => {
  it("steps in and out and fits on zero", () => {
    expect(keyZoom(1, "=")).toBeCloseTo(KEY_STEP)
    expect(keyZoom(1, "+")).toBeCloseTo(KEY_STEP)
    expect(keyZoom(1, "-")).toBeCloseTo(1 / KEY_STEP)
    expect(keyZoom(1.3, "0")).toBe("fit")
  })

  it("stops at the limits and ignores other keys", () => {
    expect(keyZoom(MAX_ZOOM, "=")).toBe(MAX_ZOOM)
    expect(keyZoom(MIN_ZOOM, "-")).toBe(MIN_ZOOM)
    expect(keyZoom(1, "a")).toBeNull()
  })
})

describe("zoom anchor", () => {
  const GAP = 20

  it("keeps the point under the pointer on the same spot of the same page", () => {
    const oldStep = 400 + GAP
    const newStep = 800 + GAP
    // Pointer 100px into page two, whose top sits at GAP + oldStep.
    const pointer = 150
    const scrollTop = GAP + oldStep + 100 - pointer
    const next = anchoredScrollTop(scrollTop, pointer, GAP, oldStep, newStep)
    // The same spot is now a fraction of the larger step into page two.
    const fraction = 100 / oldStep
    expect(next + pointer).toBeCloseTo(GAP + newStep + fraction * newStep)
  })

  it("does not drift when zooming in and back out", () => {
    const start = 1234
    const there = anchoredScrollTop(start, 200, GAP, 420, 1620)
    const back = anchoredScrollTop(there, 200, GAP, 1620, 420)
    expect(back).toBeCloseTo(start)
  })

  it("anchors horizontally on the sheet width", () => {
    const next = anchoredScrollLeft(100, 50, GAP, 600, 1200)
    expect(next + 50 - GAP).toBeCloseTo(((100 + 50 - GAP) / 600) * 1200)
  })
})
