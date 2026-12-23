import { describe, expect, it } from "vitest"

import { IDLE, indexOfActive, isMultiCell, rangeBetween, rangeOf, reduceGridKey, sameCell, scrollToReveal, type GridKeyInput, type GridLayout, type GridState } from "./grid-keys"

const layout: GridLayout = { rowIds: ["a", "b", "c"], columnIds: ["title", "qty", "st"], titleColumnId: "title", editable: true }
const key = (name: string, extra: Partial<GridKeyInput> = {}): GridKeyInput => ({ key: name, shift: false, primary: false, other: false, ...extra })
const at = (rowId: string, columnId: string, editing = false): GridState => ({ active: { rowId, columnId }, editing })

describe("moving", () => {
  it("steps with the arrows and stops at the edges", () => {
    expect(reduceGridKey(at("b", "qty"), key("ArrowDown"), layout).state).toEqual(at("c", "qty"))
    expect(reduceGridKey(at("c", "qty"), key("ArrowDown"), layout).state).toEqual(at("c", "qty"))
    expect(reduceGridKey(at("b", "qty"), key("ArrowUp"), layout).state).toEqual(at("a", "qty"))
    expect(reduceGridKey(at("a", "qty"), key("ArrowUp"), layout).state).toEqual(at("a", "qty"))
    expect(reduceGridKey(at("b", "qty"), key("ArrowRight"), layout).state).toEqual(at("b", "st"))
    expect(reduceGridKey(at("b", "st"), key("ArrowRight"), layout).state).toEqual(at("b", "st"))
    expect(reduceGridKey(at("b", "qty"), key("ArrowLeft"), layout).state).toEqual(at("b", "title"))
    expect(reduceGridKey(at("b", "title"), key("ArrowLeft"), layout).state).toEqual(at("b", "title"))
  })

  it("takes the first cell for an arrow when nothing is active", () => {
    const result = reduceGridKey(IDLE, key("ArrowRight"), layout)
    expect(result.state).toEqual(at("a", "title"))
    expect(result.handled).toBe(true)
  })

  it("starts over when the active cell has left the table", () => {
    expect(reduceGridKey(at("gone", "qty"), key("ArrowDown"), layout).state).toEqual(at("a", "title"))
  })

  it("goes to the first and last column with Home and End", () => {
    expect(reduceGridKey(at("b", "qty"), key("Home"), layout).state).toEqual(at("b", "title"))
    expect(reduceGridKey(at("b", "qty"), key("End"), layout).state).toEqual(at("b", "st"))
  })

  it("moves with Tab and wraps to the next and previous row", () => {
    expect(reduceGridKey(at("a", "title"), key("Tab"), layout).state).toEqual(at("a", "qty"))
    expect(reduceGridKey(at("a", "st"), key("Tab"), layout).state).toEqual(at("b", "title"))
    expect(reduceGridKey(at("b", "qty"), key("Tab", { shift: true }), layout).state).toEqual(at("b", "title"))
    expect(reduceGridKey(at("b", "title"), key("Tab", { shift: true }), layout).state).toEqual(at("a", "st"))
  })

  it("lets Tab leave past either end", () => {
    const last = reduceGridKey(at("c", "st"), key("Tab"), layout)
    expect(last.handled).toBe(false)
    expect(reduceGridKey(at("a", "title"), key("Tab", { shift: true }), layout).handled).toBe(false)
    expect(reduceGridKey(IDLE, key("Tab"), layout).handled).toBe(false)
  })

  it("does nothing in a table with no rows", () => {
    const empty = reduceGridKey(IDLE, key("ArrowDown"), { ...layout, rowIds: [] })
    expect(empty.handled).toBe(false)
  })
})

describe("a row shown in several groups", () => {
  // Grouped by a multi-select: "b" holds both options.
  const grouped: GridLayout = { ...layout, rowIds: ["a", "b", "b", "c"], groupKeys: ["x", "x", "y", "y"] }
  const inGroup = (rowId: string, groupKey: string) => ({ rowId, groupKey, columnId: "qty" })

  it("steps through each copy and past the last", () => {
    let state: GridState = { active: inGroup("a", "x"), editing: false }
    const seen = [1, 2, 3].map(() => {
      state = reduceGridKey(state, key("ArrowDown"), grouped).state
      return state.active
    })
    expect(seen).toEqual([inGroup("b", "x"), inGroup("b", "y"), inGroup("c", "y")])
  })

  it("ranges from one copy to the other", () => {
    const state = rangeBetween(inGroup("b", "x"), inGroup("b", "y"))
    expect(rangeOf(state, grouped)).toEqual({ rowFrom: 1, rowTo: 2, columnFrom: 1, columnTo: 1 })
  })

  it("follows a row whose value moved it to another group", () => {
    expect(indexOfActive({ active: inGroup("c", "x"), editing: false }, grouped)).toEqual({ row: 3, column: 1 })
    expect(sameCell(grouped, inGroup("c", "x"), inGroup("c", "y"))).toBe(true)
    expect(sameCell(grouped, inGroup("b", "x"), inGroup("b", "y"))).toBe(false)
  })
})

describe("Return", () => {
  it("starts editing the title cell", () => {
    const result = reduceGridKey(at("b", "title"), key("Enter"), layout)
    expect(result.state).toEqual(at("b", "title", true))
    expect(result.effects).toEqual([{ kind: "edit", seed: null }])
  })

  it("does nothing yet in another cell, and nothing in a read only table", () => {
    const other = reduceGridKey(at("b", "qty"), key("Enter"), layout)
    expect(other.state).toEqual(at("b", "qty"))
    expect(other.effects).toEqual([])
    const readOnly = reduceGridKey(at("b", "title"), key("Enter"), { ...layout, editable: false })
    expect(readOnly.state).toEqual(at("b", "title"))
    expect(readOnly.effects).toEqual([])
  })

  it("commits an edit and goes to the cell below, and stays on the last row or with Shift", () => {
    const enter = (row: string, init: Partial<GridKeyInput> = {}) => reduceGridKey(at(row, "title", true), key("Enter", init), layout)
    expect(enter("b").state).toEqual(at("c", "title"))
    expect(enter("b").effects).toEqual([{ kind: "commit" }])
    expect(enter("c").state).toEqual(at("c", "title"))
    expect(enter("b", { shift: true }).state).toEqual(at("b", "title"))
  })

  it("opens the row with the primary modifier, editable or not", () => {
    expect(reduceGridKey(at("b", "qty"), key("Enter", { primary: true }), layout).effects).toEqual([{ kind: "open", rowId: "b" }])
    expect(reduceGridKey(at("b", "title"), key("Enter", { primary: true }), { ...layout, editable: false }).effects).toEqual([
      { kind: "open", rowId: "b" },
    ])
    expect(reduceGridKey(IDLE, key("Enter", { primary: true }), layout).handled).toBe(false)
  })
})

describe("Escape", () => {
  it("cancels an edit, then clears the active cell", () => {
    const cancelled = reduceGridKey(at("b", "title", true), key("Escape"), layout)
    expect(cancelled.state).toEqual(at("b", "title"))
    expect(cancelled.effects).toEqual([{ kind: "cancel" }])
    const cleared = reduceGridKey(cancelled.state, key("Escape"), layout)
    expect(cleared.state).toEqual(IDLE)
    expect(cleared.handled).toBe(true)
    expect(cleared.effects).toEqual([])
  })

  it("leaves ticking a row to Shift+Space, which keeps the cell", () => {
    const ticked = reduceGridKey(at("b", "qty"), key(" ", { shift: true }), layout)
    expect(ticked.state).toEqual(at("b", "qty"))
    expect(ticked.effects).toEqual([{ kind: "tick", rowId: "b" }])
  })

  it("is not the grid's when nothing is active", () => {
    expect(reduceGridKey(IDLE, key("Escape"), layout).handled).toBe(false)
  })
})

describe("typing", () => {
  it("starts editing the title cell with the character", () => {
    const result = reduceGridKey(at("b", "title"), key("x"), layout)
    expect(result.state).toEqual(at("b", "title", true))
    expect(result.effects).toEqual([{ kind: "edit", seed: "x" }])
  })

  it("ignores a character elsewhere, a space, a chord and a read only table", () => {
    expect(reduceGridKey(at("b", "qty"), key("x"), layout).handled).toBe(false)
    expect(reduceGridKey(at("b", "title"), key(" "), layout).handled).toBe(false)
    expect(reduceGridKey(at("b", "title"), key("x", { primary: true }), layout).handled).toBe(false)
    expect(reduceGridKey(at("b", "title"), key("x"), { ...layout, editable: false }).handled).toBe(false)
  })

  it("leaves other keys to the field while editing", () => {
    expect(reduceGridKey(at("b", "title", true), key("ArrowLeft"), layout).handled).toBe(false)
    expect(reduceGridKey(at("b", "title", true), key("x"), layout).handled).toBe(false)
  })

  it("commits and moves on Tab while editing", () => {
    const result = reduceGridKey(at("b", "title", true), key("Tab"), layout)
    expect(result.state).toEqual(at("b", "qty"))
    expect(result.effects).toEqual([{ kind: "commit" }])
  })
})

describe("Tab out of the last cell while editing", () => {
  it("ends the edit without an effect and releases the key", () => {
    const result = reduceGridKey(at("c", "st", true), key("Tab"), layout)
    expect(result.handled).toBe(false)
    expect(result.effects).toEqual([])
    expect(result.state.editing).toBe(false)
  })
})

describe("starting from the first row on screen", () => {
  it("lands there for an arrow, Home or End when nothing is active", () => {
    const shown = { ...layout, startRow: 2 }
    expect(reduceGridKey(IDLE, key("ArrowDown"), shown).state).toEqual(at("c", "title"))
    expect(reduceGridKey(IDLE, key("End"), shown).state).toEqual(at("c", "st"))
    expect(reduceGridKey(IDLE, key("ArrowDown"), { ...layout, startRow: 99 }).state).toEqual(at("c", "title"))
  })
})

describe("helpers", () => {
  it("finds the active cell, or null once it has left", () => {
    expect(indexOfActive(at("c", "qty"), layout)).toEqual({ row: 2, column: 1 })
    expect(indexOfActive(at("c", "nope"), layout)).toBeNull()
    expect(indexOfActive(IDLE, layout)).toBeNull()
  })

  it("scrolls only as far as a span needs to show, under an inset header", () => {
    expect(scrollToReveal(500, 34, 400, 340, 34)).toBe(400)
    expect(scrollToReveal(100, 34, 400, 340, 34)).toBe(66)
    expect(scrollToReveal(900, 34, 400, 340, 34)).toBe(594)
    expect(scrollToReveal(10, 34, 400, 340, 34)).toBe(0)
  })
})

describe("ranges", () => {
  const big: GridLayout = { rowIds: ["a", "b", "c", "d"], columnIds: ["title", "qty", "st"], titleColumnId: "title", editable: true }
  const pos = (rowId: string, columnId: string) => ({ rowId, columnId })

  it("extends with Shift+arrows from the cell that was active and keeps the anchor", () => {
    const one = reduceGridKey(at("b", "qty"), key("ArrowDown", { shift: true }), big).state
    expect(one).toMatchObject({ active: pos("c", "qty"), anchor: pos("b", "qty") })
    const two = reduceGridKey(one, key("ArrowRight", { shift: true }), big).state
    expect(two).toMatchObject({ active: pos("c", "st"), anchor: pos("b", "qty") })
    expect(rangeOf(two, big)).toEqual({ rowFrom: 1, rowTo: 2, columnFrom: 1, columnTo: 2 })
  })

  it("jumps with Ctrl and extends to the edge with Ctrl+Shift", () => {
    expect(reduceGridKey(at("b", "qty"), key("ArrowDown", { primary: true }), big).state).toEqual(at("d", "qty"))
    expect(reduceGridKey(at("b", "qty"), key("ArrowLeft", { primary: true }), big).state).toEqual(at("b", "title"))
    const edge = reduceGridKey(at("b", "qty"), key("ArrowDown", { primary: true, shift: true }), big).state
    expect(rangeOf(edge, big)).toEqual({ rowFrom: 1, rowTo: 3, columnFrom: 1, columnTo: 1 })
  })

  it("extends to the ends of the row with Shift+Home and Shift+End", () => {
    const state = reduceGridKey(at("b", "qty"), key("End", { shift: true }), big).state
    expect(rangeOf(state, big)).toEqual({ rowFrom: 1, rowTo: 1, columnFrom: 1, columnTo: 2 })
  })

  it("selects every shown cell on Ctrl+A and collapses on Escape before leaving the cell", () => {
    const all = reduceGridKey(at("b", "qty"), key("a", { primary: true }), big)
    expect(all.handled).toBe(true)
    expect(rangeOf(all.state, big)).toEqual({ rowFrom: 0, rowTo: 3, columnFrom: 0, columnTo: 2 })
    const collapsed = reduceGridKey(all.state, key("Escape"), big)
    expect(collapsed.state.active).toEqual(pos("b", "qty"))
    expect(collapsed.state.anchor).toBeUndefined()
    expect(collapsed.effects).toEqual([])
    expect(reduceGridKey(collapsed.state, key("Escape"), big).state).toEqual(IDLE)
  })

  it("collapses to the active cell when the anchor leaves the layout", () => {
    const state: GridState = { active: pos("b", "qty"), anchor: pos("zz", "qty"), editing: false }
    expect(rangeOf(state, big)).toEqual({ rowFrom: 1, rowTo: 1, columnFrom: 1, columnTo: 1 })
    expect(rangeOf({ active: pos("zz", "qty"), editing: false }, big)).toBeNull()
  })

  it("moves one cell and drops the range on a plain arrow, Tab and Return", () => {
    const range: GridState = { active: pos("c", "st"), anchor: pos("a", "title"), editing: false }
    expect(reduceGridKey(range, key("ArrowUp"), big).state.anchor).toBeUndefined()
    expect(reduceGridKey(range, key("Tab"), big).state.anchor).toBeUndefined()
    expect(reduceGridKey(range, key("Enter"), big).state.anchor).toBeUndefined()
  })

  it("makes a range between two cells for Shift+click and drag, and none for one cell", () => {
    expect(rangeBetween(pos("a", "title"), pos("c", "qty"))).toMatchObject({ anchor: pos("a", "title"), active: pos("c", "qty") })
    expect(rangeBetween(pos("a", "title"), pos("a", "title")).anchor).toBeUndefined()
    expect(isMultiCell(rangeOf(rangeBetween(pos("a", "title"), pos("c", "qty")), big))).toBe(true)
  })

  it("ends the range when a character opens the title editor", () => {
    const range: GridState = { active: pos("c", "title"), anchor: pos("a", "title"), editing: false }
    const result = reduceGridKey(range, key("x"), big)
    expect(result.state).toMatchObject({ editing: true })
    expect(result.state.anchor).toBeUndefined()
  })

  it("leaves a stale anchor alone on Escape so the first Escape still leaves the cell", () => {
    const stale: GridState = { active: pos("b", "qty"), anchor: pos("zz", "qty"), editing: false }
    expect(reduceGridKey(stale, key("Escape"), big).state).toEqual(IDLE)
  })

  it("ranges over the rows and columns the layout holds, so rows and columns left out are never in it", () => {
    const filtered: GridLayout = { rowIds: ["a", "c"], columnIds: ["title", "st"], titleColumnId: "title", editable: true }
    const state: GridState = { active: pos("c", "st"), anchor: pos("a", "title"), editing: false }
    expect(rangeOf(state, filtered)).toEqual({ rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 1 })
    expect(rangeOf({ active: pos("b", "title"), anchor: pos("a", "title"), editing: false }, filtered)).toBeNull()
  })
})
