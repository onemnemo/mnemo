import { describe, expect, it } from "vitest"

import { placeChild, placeLoose, PLACEMENT_GAP_X, PLACEMENT_GAP_Y, stepDownClear } from "./placement"

const box = (x: number, y: number, width = 100, height = 40) => ({ x, y, width, height })
const SIZE = { width: 68, height: 30 }

describe("placing a child", () => {
  it("puts a first child beside its parent and level with its middle", () => {
    const at = placeChild(box(0, 0), null, [], SIZE)

    expect(at.x).toBe(100 + PLACEMENT_GAP_X)
    expect(at.y).toBe(5)
  })

  it("stacks the next child under the lowest one there already", () => {
    const parent = box(0, 0)
    const at = placeChild(parent, null, [box(200, 0, 80, 30), box(200, 60, 80, 30)], SIZE)

    expect(at.y).toBe(90 + PLACEMENT_GAP_Y)
  })

  it("keeps growing the way the branch already grows", () => {
    const parent = box(-400, 0)
    const at = placeChild(parent, box(0, 0), [], SIZE)

    expect(at.x).toBe(-400 - PLACEMENT_GAP_X - SIZE.width)
  })

  it("grows rightward when the parent sits square above its own parent", () => {
    expect(placeChild(box(0, -200), box(0, 0), [], SIZE).x).toBe(100 + PLACEMENT_GAP_X)
  })
})

describe("placing a loose node", () => {
  it("starts at the origin on an empty map", () => {
    expect(placeLoose([])).toEqual({ x: 0, y: 0 })
  })

  it("goes clear to the right of everything else", () => {
    expect(placeLoose([box(0, 0), box(300, 40)])).toEqual({ x: 400 + PLACEMENT_GAP_X, y: 0 })
  })
})

describe("moving a paste clear of what is already there", () => {
  it("stays put when nothing is in the way", () => {
    expect(stepDownClear([box(0, 0)], [box(200, 0), box(0, 100)])).toBe(0)
  })

  it("moves below a node it would land on", () => {
    expect(stepDownClear([box(0, 0)], [box(20, 10)])).toBe(50 + PLACEMENT_GAP_Y)
  })

  it("keeps going past a second node in the way", () => {
    const dy = stepDownClear([box(0, 0)], [box(0, 0), box(0, 60)])

    expect(dy).toBe(100 + PLACEMENT_GAP_Y)
  })

  it("moves the group by the most any one of its boxes needs", () => {
    const dy = stepDownClear([box(0, 0), box(150, 100)], [box(160, 110)])

    expect(dy).toBe(110 + 40 + PLACEMENT_GAP_Y - 100)
  })

  it("leaves nodes beside the group out of it", () => {
    expect(stepDownClear([box(0, 0)], [box(100, 0)])).toBe(0)
  })
})
