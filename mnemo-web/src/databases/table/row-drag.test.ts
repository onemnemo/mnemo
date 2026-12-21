import { describe, expect, it } from "vitest"

import { autoScrollDelta, dropPlace, groupAcceptsDrops, groupCellChange, overDropArea, slotAt, type DragItem } from "./row-drag"

const row = (id: string, groupKey = "all"): DragItem => ({ kind: "row", id, groupKey })
const edge: DragItem = { kind: "edge" }
const header = (key: string): DragItem => ({ kind: "group", key })
const open = { collapsed: new Set<string>(), crossGroups: true }

describe("slotAt", () => {
  it("rounds to the nearest line and stays inside the list", () => {
    expect(slotAt(50, 5, 34)).toBe(1)
    expect(slotAt(52, 5, 34)).toBe(2)
    expect(slotAt(-40, 5, 34)).toBe(0)
    expect(slotAt(900, 5, 34)).toBe(5)
  })
})

describe("dropPlace in a list with no groups", () => {
  const items = [row("a"), row("b"), row("c"), row("d"), edge, edge]

  it("names both neighbours between two rows", () => {
    expect(dropPlace(items, 2, "a", open)).toEqual({ slot: 2, groupKey: "all", afterRowId: "b", beforeRowId: "c" })
  })

  it("leaves the dragged row out of the neighbours", () => {
    expect(dropPlace(items, 3, "b", open)).toEqual({ slot: 3, groupKey: "all", afterRowId: "c", beforeRowId: "d" })
  })

  it("names only the row below at the top and only the row above at the end", () => {
    expect(dropPlace(items, 0, "c", open)).toEqual({ slot: 0, groupKey: "all", beforeRowId: "a" })
    expect(dropPlace(items, 4, "a", open)).toEqual({ slot: 4, groupKey: "all", afterRowId: "d" })
  })

  it("moves a line under the new-row line and footer back above them", () => {
    expect(dropPlace(items, 6, "a", open)).toEqual({ slot: 4, groupKey: "all", afterRowId: "d" })
  })

  it("is no place at the row's own spot", () => {
    expect(dropPlace(items, 1, "b", open)).toBeNull()
    expect(dropPlace(items, 2, "b", open)).toBeNull()
  })

  it("is no place for a row that is not in the list", () => {
    expect(dropPlace(items, 2, "zzz", open)).toBeNull()
  })
})

describe("dropPlace between groups", () => {
  const items = [header("opt:x"), row("a", "opt:x"), row("b", "opt:x"), edge, edge, header("opt:y"), row("c", "opt:y"), edge, edge, header("none"), edge, edge]

  it("puts a line right under a header at the top of that group", () => {
    expect(dropPlace(items, 6, "a", open)).toEqual({ slot: 6, groupKey: "opt:y", beforeRowId: "c" })
  })

  it("takes a line under a group's last row as the end of that group", () => {
    expect(dropPlace(items, 7, "a", open)).toEqual({ slot: 7, groupKey: "opt:y", afterRowId: "c" })
  })

  it("treats a line above the first header as the top of the first group", () => {
    expect(dropPlace(items, 0, "b", open)).toEqual({ slot: 1, groupKey: "opt:x", beforeRowId: "a" })
  })

  it("has no neighbours in an empty group", () => {
    expect(dropPlace(items, 10, "a", open)).toEqual({ slot: 10, groupKey: "none" })
  })

  it("refuses a collapsed group", () => {
    expect(dropPlace(items, 7, "a", { ...open, collapsed: new Set(["opt:y"]) })).toBeNull()
  })

  it("refuses another group when rows may not leave theirs, and still allows the row's own", () => {
    const own = { ...open, crossGroups: false }
    expect(dropPlace(items, 7, "a", own)).toBeNull()
    expect(dropPlace(items, 3, "a", own)).toEqual({ slot: 3, groupKey: "opt:x", afterRowId: "b" })
  })
})

describe("dropPlace for a row shown in two groups", () => {
  const items = [header("opt:x"), row("a", "opt:x"), row("b", "opt:x"), edge, header("opt:y"), row("b", "opt:y"), row("c", "opt:y"), edge]

  it("takes the copy the drag started on", () => {
    // For the second copy of b, the line under it is where it already is. For the first copy it is a move into y.
    expect(dropPlace(items, 6, "b", open, "opt:y")).toBeNull()
    expect(dropPlace(items, 6, "b", open, "opt:x")).toEqual({ slot: 6, groupKey: "opt:y", beforeRowId: "c" })
  })
})

describe("autoScrollDelta", () => {
  it("scrolls up near the top edge, down near the bottom, and not in between", () => {
    expect(autoScrollDelta(10, 0, 500)).toBeLessThan(0)
    expect(autoScrollDelta(490, 0, 500)).toBeGreaterThan(0)
    expect(autoScrollDelta(250, 0, 500)).toBe(0)
  })

  it("goes faster the closer the pointer is to the edge", () => {
    expect(Math.abs(autoScrollDelta(0, 0, 500))).toBeGreaterThan(Math.abs(autoScrollDelta(40, 0, 500)))
  })
})

describe("overDropArea", () => {
  const area = { left: 100, right: 900, top: 100, bottom: 2000 }
  it("takes the area and a little around it", () => {
    expect(overDropArea(500, 500, area, [])).toBe(true)
    expect(overDropArea(930, 500, area, [])).toBe(true)
    expect(overDropArea(1000, 500, area, [])).toBe(false)
    expect(overDropArea(500, 40, area, [])).toBe(false)
  })

  it("leaves out what the scrollers hide", () => {
    const clip = { left: 0, right: 600, top: 0, bottom: 700 }
    expect(overDropArea(620, 500, area, [undefined, clip])).toBe(true)
    expect(overDropArea(800, 500, area, [undefined, clip])).toBe(false)
    expect(overDropArea(500, 800, area, [clip])).toBe(false)
    expect(overDropArea(500, 80, area, [{ ...clip, bottom: 90 }])).toBe(false)
  })
})

describe("groupCellChange", () => {
  const options = (...ids: string[]) => ({ options: ids.map((id) => ({ kind: "item" as const, item: { id, deleted: id === "gone" } })) })
  const select = { id: "st", type: "select", config: options("o1", "o2", "gone") }
  it("sets an option, a checkbox value, or clears for the group with no value", () => {
    expect(groupCellChange(select, "opt:o2")).toEqual({ set: { st: { kind: "option", tag: "select", optionId: "o2" } } })
    expect(groupCellChange({ id: "s", type: "status", config: options("o1") }, "opt:o1")).toEqual({ set: { s: { kind: "option", tag: "status", optionId: "o1" } } })
    expect(groupCellChange({ id: "ok", type: "check" }, "check:true")).toEqual({ set: { ok: { kind: "check", value: true } } })
    expect(groupCellChange(select, "none")).toEqual({ clear: ["st"] })
  })

  it("has no change for a group type a drop cannot set", () => {
    expect(groupCellChange({ id: "m", type: "multi" }, "opt:o1")).toBeNull()
    expect(groupCellChange(undefined, "opt:o1")).toBeNull()
    expect(groupCellChange(select, "opt:gone")).toBeNull()
    expect(groupCellChange(select, "opt:unknown")).toBeNull()
    expect(groupAcceptsDrops({ id: "m", type: "multi" })).toBe(false)
    expect(groupAcceptsDrops(select)).toBe(true)
  })
})
