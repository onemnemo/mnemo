import { describe, expect, it } from "vitest"

import { aroundCount } from "./count-label"

describe("aroundCount", () => {
  it("splits a trailing label from the number", () => {
    expect(aroundCount((n) => `${n} new`)).toEqual(["", " new"])
  })

  it("keeps text on both sides for a language that wraps the number", () => {
    expect(aroundCount((n) => `davon ${n} neu`)).toEqual(["davon ", " neu"])
  })

  it("gives the whole text and no after part when a translation has no spot for the number", () => {
    expect(aroundCount(() => "new")).toEqual(["new", null])
  })
})
