import { describe, expect, it } from "vitest"

import { BRANCH_MATERIALS, edgeDefaultsFor, materialOf } from "./material"

describe("branch material", () => {
  it("reads back every material it writes", () => {
    for (const entry of BRANCH_MATERIALS) {
      expect(materialOf(edgeDefaultsFor(entry.value))).toBe(entry.value)
    }
  })

  it("draws a map that never chose one as a line", () => {
    expect(materialOf(null)).toBe("line")
    expect(materialOf(undefined)).toBe("line")
    expect(materialOf({})).toBe("line")
  })

  it("writes both fields whichever material is picked", () => {
    for (const entry of BRANCH_MATERIALS) {
      const written = edgeDefaultsFor(entry.value)
      expect(written.widthProfile).toBeDefined()
      expect(written.routing).toBeDefined()
    }
  })

  it("keeps a taper a taper whatever it is routed along", () => {
    expect(materialOf({ widthProfile: "taper", routing: "orthogonal" })).toBe("taper")
  })
})
