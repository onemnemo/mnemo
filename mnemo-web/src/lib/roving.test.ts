import { describe, expect, it } from "vitest"

import { rovingIndex } from "./roving"

describe("rovingIndex", () => {
  it("steps with the arrows and wraps at the ends", () => {
    expect(rovingIndex("ArrowRight", 0, 3)).toBe(1)
    expect(rovingIndex("ArrowDown", 2, 3)).toBe(0)
    expect(rovingIndex("ArrowLeft", 1, 3)).toBe(0)
    expect(rovingIndex("ArrowUp", 0, 3)).toBe(2)
  })

  it("jumps to the ends with Home and End", () => {
    expect(rovingIndex("Home", 2, 4)).toBe(0)
    expect(rovingIndex("End", 0, 4)).toBe(3)
  })

  it("ignores other keys and empty groups", () => {
    expect(rovingIndex("a", 0, 3)).toBeNull()
    expect(rovingIndex("ArrowRight", 0, 0)).toBeNull()
  })

  it("skips choices that cannot be chosen", () => {
    const skip = (at: number) => at === 1 || at === 3
    expect(rovingIndex("ArrowRight", 0, 4, skip)).toBe(2)
    expect(rovingIndex("ArrowLeft", 2, 4, skip)).toBe(0)
    expect(rovingIndex("Home", 2, 4, skip)).toBe(0)
    expect(rovingIndex("End", 0, 4, skip)).toBe(2)
  })

  it("gives up when nothing can be chosen", () => {
    expect(rovingIndex("ArrowRight", 0, 2, () => true)).toBeNull()
  })

  it("treats an index outside the group as the position before the first", () => {
    expect(rovingIndex("ArrowRight", -1, 3)).toBe(0)
    expect(rovingIndex("ArrowLeft", -1, 3)).toBe(1)
  })
})
