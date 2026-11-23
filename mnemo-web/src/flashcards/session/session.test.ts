import { describe, expect, it } from "vitest"

import { aheadDaysOf } from "./session"

describe("aheadDaysOf", () => {
  it("reads the window off an ahead route", () => {
    expect(aheadDaysOf("ahead", "3")).toBe(3)
    expect(aheadDaysOf("ahead", "7")).toBe(7)
  })

  it("is null for any other mode", () => {
    expect(aheadDaysOf("review", "3")).toBeNull()
    expect(aheadDaysOf("cram", "7")).toBeNull()
    expect(aheadDaysOf(undefined, undefined)).toBeNull()
  })

  it("is null for a window the menu does not offer", () => {
    expect(aheadDaysOf("ahead", "5")).toBeNull()
    expect(aheadDaysOf("ahead", "soon")).toBeNull()
    expect(aheadDaysOf("ahead", undefined)).toBeNull()
  })
})
