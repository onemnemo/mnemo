import { describe, expect, it } from "vitest"

import type { Property, View } from "../model/schema"
import { sharedWidths } from "./column-width"

const columns = (...types: string[]) => types.map((type, index) => ({ id: `p${String(index)}`, type }) as Property)
const view = (widths?: Record<string, number>) => ({ id: "v", widths }) as unknown as View
const total = (widths: number[]) => widths.reduce((sum, width) => sum + width, 0)

describe("sharedWidths", () => {
  it("fills the room to the pixel, growing and shrinking from the width each type starts with", () => {
    const three = columns("title", "status", "text")
    expect(sharedWidths(three, view(), 650)).toEqual([300, 150, 200])
    expect(sharedWidths(three, view(), 975)).toEqual([450, 225, 300])
    for (const room of [601, 777, 1033]) expect(total(sharedWidths(three, view(), room))).toBe(room)
  })

  it("gives the room a full column does not take to the others, and leaves what is over empty", () => {
    expect(sharedWidths(columns("title", "check", "text"), view(), 900)).toEqual([456, 140, 304])
    expect(sharedWidths(columns("title", "check", "text"), view(), 2000)).toEqual([640, 140, 360])
  })

  it("stops at the least widths, so the table scrolls sideways", () => {
    expect(sharedWidths(columns("title", "status", "number", "check", "text"), view(), 300)).toEqual([260, 140, 100, 120, 160])
  })

  it("shares the reach as well only when the least widths need more than the room", () => {
    const five = columns("title", "status", "number", "check", "text")
    expect(total(sharedWidths(five, view(), 780, 300))).toBe(780)
    expect(total(sharedWidths(five, view(), 700, 300))).toBe(1000)
    expect(total(sharedWidths(five, view(), 700, 20))).toBe(780)
  })

  it("does not share once a shown column has a width of its own", () => {
    expect(sharedWidths(columns("title", "text"), view({ p1: 90 }), 1200)).toEqual([280, 90])
    expect(total(sharedWidths(columns("title", "text"), view({ hidden: 90 }), 600))).toBe(600)
  })

  it("does not share before the room is measured", () => {
    expect(sharedWidths(columns("title", "text"), view(), null)).toEqual([280, 200])
    expect(sharedWidths(columns("title", "text"), view(), 0)).toEqual([280, 200])
  })
})
