import { describe, expect, it } from "vitest"

import { extendRange, headerState, pruneSelection, toggleAll, toggleId } from "./row-select"

const order = ["a", "b", "c", "d", "e"]

describe("toggleId", () => {
  it("adds a row and takes it off again, leaving the input alone", () => {
    const none: ReadonlySet<string> = new Set()
    const one = toggleId(none, "a")
    expect([...one]).toEqual(["a"])
    expect(none.size).toBe(0)
    expect(toggleId(one, "a").size).toBe(0)
  })
})

describe("extendRange", () => {
  it("ticks every row between the anchor and the row, in either direction", () => {
    expect([...extendRange(new Set(["b"]), order, "b", "d")]).toEqual(["b", "c", "d"])
    expect([...extendRange(new Set(["d"]), order, "d", "b")].sort()).toEqual(["b", "c", "d"])
  })

  it("keeps the rows already ticked", () => {
    expect([...extendRange(new Set(["a", "e"]), order, "b", "c")].sort()).toEqual(["a", "b", "c", "e"])
  })

  it("toggles the row alone when the anchor is not in the order", () => {
    expect([...extendRange(new Set(), order, null, "c")]).toEqual(["c"])
    expect([...extendRange(new Set(), order, "gone", "c")]).toEqual(["c"])
  })
})

describe("pruneSelection", () => {
  it("returns the same set when every row is still shown", () => {
    const selection = new Set(["a", "b"])
    expect(pruneSelection(selection, new Set(["a", "b", "c"]))).toBe(selection)
  })

  it("drops the rows that left", () => {
    expect([...pruneSelection(new Set(["a", "b"]), new Set(["b"]))]).toEqual(["b"])
  })
})

describe("header box", () => {
  it("is off, mixed or on over the shown rows", () => {
    expect(headerState(new Set(), order)).toBe(false)
    expect(headerState(new Set(["a"]), order)).toBe("indeterminate")
    expect(headerState(new Set(order), order)).toBe(true)
    expect(headerState(new Set(["a"]), [])).toBe(false)
  })

  it("ticks every row, or clears them when all are ticked", () => {
    expect([...toggleAll(new Set(["a"]), order)].sort()).toEqual(order)
    expect(toggleAll(new Set(order), order).size).toBe(0)
  })
})
