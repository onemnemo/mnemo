import { describe, expect, it } from "vitest"

import type { RefInfo } from "./content"
import { sameRefs } from "./useRefs"

const refs = (entries: Array<[string, RefInfo]>) => new Map(entries)

describe("sameRefs", () => {
  it("treats equal content as the same", () => {
    const a = refs([["note:1", { label: "A" }], ["deck:2", { label: "B", badge: "3 due" }]])
    const b = refs([["note:1", { label: "A" }], ["deck:2", { label: "B", badge: "3 due" }]])
    expect(sameRefs(a, b)).toBe(true)
  })

  it("sees a changed label, badge, missing flag or key set", () => {
    const base = refs([["note:1", { label: "A" }]])
    expect(sameRefs(base, refs([["note:1", { label: "B" }]]))).toBe(false)
    expect(sameRefs(base, refs([["note:1", { label: "A", badge: "1 due" }]]))).toBe(false)
    expect(sameRefs(base, refs([["note:1", { label: "A", missing: true }]]))).toBe(false)
    expect(sameRefs(base, refs([]))).toBe(false)
  })

  it("does not tell an absent missing flag from false", () => {
    expect(sameRefs(refs([["k", { label: "A" }]]), refs([["k", { label: "A", missing: false }]]))).toBe(true)
  })
})
