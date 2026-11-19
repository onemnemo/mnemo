import { describe, expect, it } from "vitest"

import { barFraction, chartScale } from "./scale"

describe("chartScale", () => {
  it("follows the busiest day when the days are comparable", () => {
    expect(chartScale([20, 12, 9, 15])).toBe(20)
  })

  it("stops following a day more than twice the next largest", () => {
    expect(chartScale([582, 40, 30, 25])).toBe(80)
  })

  it("lets a day exactly twice the next fill the chart without capping it", () => {
    expect(chartScale([80, 40, 10])).toBe(80)
  })

  it("follows the only busy day when every other day is empty", () => {
    expect(chartScale([30, 0, 0])).toBe(30)
  })

  it("never returns zero, so an empty window divides safely", () => {
    expect(chartScale([0, 0, 0])).toBe(1)
    expect(chartScale([])).toBe(1)
  })
})

describe("barFraction", () => {
  it("draws a capped day at full height", () => {
    expect(barFraction(582, 80)).toBe(1)
  })

  it("keeps the proportions of the days under the cap", () => {
    expect(barFraction(40, 80)).toBe(0.5)
    expect(barFraction(0, 80)).toBe(0)
  })
})
