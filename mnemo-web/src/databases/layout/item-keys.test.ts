import { describe, expect, it } from "vitest"

import { reduceItemKey, type ItemKeyInput, type ItemLayout } from "./item-keys"

const press = (key: string, mods: Partial<Omit<ItemKeyInput, "key">> = {}): ItemKeyInput => ({ key, shift: false, primary: false, other: false, ...mods })

const list: ItemLayout = { columns: [["a", "b", "c"]], topOf: (id) => ["a", "b", "c"].indexOf(id) * 34, editable: true, ticked: false }

// Three columns with an empty one between: x1 at 0, x2 at 100; nothing; z1 at 0, z2 at 60, z3 at 200.
const tops: Record<string, number> = { x1: 0, x2: 100, z1: 0, z2: 60, z3: 200 }
const board: ItemLayout = { columns: [["x1", "x2"], [], ["z1", "z2", "z3"]], topOf: (id) => tops[id] ?? 0, editable: true, ticked: false }

describe("a list", () => {
  it("starts at the first row on an arrow and moves up and down, stopping at the ends", () => {
    let state = reduceItemKey({ active: null }, press("ArrowDown"), list).state
    expect(state.active).toBe("a")
    state = reduceItemKey(state, press("ArrowDown"), list).state
    expect(state.active).toBe("b")
    const end = reduceItemKey({ active: "c" }, press("ArrowDown"), list)
    expect(end).toMatchObject({ handled: true, state: { active: "c" } })
    const top = reduceItemKey({ active: "a" }, press("ArrowUp"), list)
    expect(top).toMatchObject({ handled: true, state: { active: "a" } })
  })

  it("goes to either end with Home and End, with or without Primary", () => {
    expect(reduceItemKey({ active: "b" }, press("End"), list).state.active).toBe("c")
    expect(reduceItemKey({ active: "b" }, press("Home"), list).state.active).toBe("a")
    expect(reduceItemKey({ active: "b" }, press("Home", { primary: true }), list).state.active).toBe("a")
  })

  it("does nothing with Left and Right", () => {
    expect(reduceItemKey({ active: "b" }, press("ArrowLeft"), list).state.active).toBe("b")
  })

  it("opens on Return and Primary+Return, and renames on F2", () => {
    expect(reduceItemKey({ active: "b" }, press("Enter"), list).effects).toEqual([{ kind: "open", rowId: "b" }])
    expect(reduceItemKey({ active: "b" }, press("Enter", { primary: true }), list).effects).toEqual([{ kind: "open", rowId: "b" }])
    expect(reduceItemKey({ active: "b" }, press("F2"), list).effects).toEqual([{ kind: "rename", rowId: "b" }])
  })

  it("ticks with Space and ticks a run with Shift and an arrow", () => {
    expect(reduceItemKey({ active: "b" }, press(" "), list).effects).toEqual([{ kind: "tick", rowId: "b" }])
    const run = reduceItemKey({ active: "a" }, press("ArrowDown", { shift: true }), list)
    expect(run.state.active).toBe("b")
    expect(run.effects).toEqual([{ kind: "tick-range", from: "a", to: "b" }])
  })

  it("trashes the active row when nothing is ticked and the ticked rows when some are", () => {
    expect(reduceItemKey({ active: "b" }, press("Delete"), list).effects).toEqual([{ kind: "trash", rowId: "b" }])
    expect(reduceItemKey({ active: "b" }, press("Backspace"), { ...list, ticked: true }).effects).toEqual([{ kind: "trash", rowId: null }])
  })

  it("duplicates the active row with Primary+D unless rows are ticked, which the view duplicates itself", () => {
    expect(reduceItemKey({ active: "b" }, press("d", { primary: true }), list).effects).toEqual([{ kind: "duplicate", rowId: "b" }])
    expect(reduceItemKey({ active: "b" }, press("d", { primary: true }), { ...list, ticked: true }).handled).toBe(false)
  })

  it("ticks every row with Primary+A and clears ticks, then the active row, with Escape", () => {
    expect(reduceItemKey({ active: null }, press("a", { primary: true }), list).effects).toEqual([{ kind: "tick-all" }])
    expect(reduceItemKey({ active: "b" }, press("Escape"), { ...list, ticked: true }).effects).toEqual([{ kind: "clear-ticks" }])
    expect(reduceItemKey({ active: "b" }, press("Escape"), list)).toMatchObject({ handled: true, state: { active: null } })
    expect(reduceItemKey({ active: null }, press("Escape"), list).handled).toBe(false)
  })

  it("writes nothing in a read-only view but still moves and opens", () => {
    const readOnly = { ...list, editable: false }
    expect(reduceItemKey({ active: "b" }, press("Delete"), readOnly).handled).toBe(false)
    expect(reduceItemKey({ active: "b" }, press("F2"), readOnly).handled).toBe(false)
    expect(reduceItemKey({ active: "b" }, press(" "), readOnly).handled).toBe(false)
    expect(reduceItemKey({ active: "b" }, press("ArrowDown"), readOnly).state.active).toBe("c")
    expect(reduceItemKey({ active: "b" }, press("Enter"), readOnly).effects).toEqual([{ kind: "open", rowId: "b" }])
  })

  it("treats an active row that left the view as none", () => {
    expect(reduceItemKey({ active: "gone" }, press("ArrowDown"), list).state.active).toBe("a")
  })

  it("leaves keys with Alt alone", () => {
    expect(reduceItemKey({ active: "b" }, press("ArrowDown", { other: true }), list).handled).toBe(false)
  })
})

describe("a board", () => {
  it("moves to the card at the nearest height in the next column with cards, skipping an empty one", () => {
    expect(reduceItemKey({ active: "x2" }, press("ArrowRight"), board).state.active).toBe("z2")
    expect(reduceItemKey({ active: "z3" }, press("ArrowLeft"), board).state.active).toBe("x2")
    expect(reduceItemKey({ active: "x1" }, press("ArrowLeft"), board)).toMatchObject({ handled: true, state: { active: "x1" } })
  })

  it("keeps Up and Down, Home and End inside the column", () => {
    expect(reduceItemKey({ active: "z1" }, press("ArrowDown"), board).state.active).toBe("z2")
    expect(reduceItemKey({ active: "z1" }, press("End"), board).state.active).toBe("z3")
    expect(reduceItemKey({ active: "x2" }, press("ArrowDown"), board).state.active).toBe("x2")
  })

  it("goes to the first card of the first column and the last of the last with Primary+Home and End", () => {
    expect(reduceItemKey({ active: "z2" }, press("Home", { primary: true }), board).state.active).toBe("x1")
    expect(reduceItemKey({ active: "x1" }, press("End", { primary: true }), board).state.active).toBe("z3")
  })
})
