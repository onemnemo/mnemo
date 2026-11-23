import { describe, expect, it } from "vitest"

import { dueBuckets } from "./dueBuckets"

describe("dueBuckets", () => {
  it("splits the work into the library's new, learning and due order", () => {
    expect(dueBuckets({ new: 20, learning: 3, due: 16, total: 39 })).toEqual([
      { kind: "new", count: 20 },
      { kind: "learning", count: 3 },
      { kind: "due", count: 16 },
    ])
  })

  it("drops the buckets at zero", () => {
    expect(dueBuckets({ new: 20, learning: 0, due: 16, total: 36 }).map((bucket) => bucket.kind)).toEqual(["new", "due"])
    expect(dueBuckets({ new: 0, learning: 0, due: 0, total: 0 })).toEqual([])
  })
})
