import { describe, expect, it } from "vitest"

import { decodeSchema, type Property, type View } from "../model/schema"
import {
  calcLabelKey,
  calculationsFor,
  clampWidth,
  copyName,
  deletedPropertiesOf,
  firstCondition,
  hiddenPropertiesOf,
  moveAfter,
  moveId,
  reorderTarget,
  slotLeft,
  sortOn,
  TYPE_CHOICES,
  visibleIdsOf,
} from "./column-edits"

const schema = decodeSchema({
  properties: [
    { id: "title", name: "Name", type: "title" },
    { id: "a", name: "A", type: "number" },
    { id: "b", name: "B", type: "check" },
    { id: "c", name: "C", type: "text", deleted: true },
    { id: "d", name: "D", type: "date" },
  ],
  views: [],
})

describe("column order", () => {
  it("lists the live properties when a view has no list, and the list otherwise", () => {
    expect(visibleIdsOf({ id: "v" }, schema)).toEqual(["title", "a", "b", "d"])
    expect(visibleIdsOf({ id: "v", visible: ["d", "title", "c", "zz"] }, schema)).toEqual(["d", "title"])
  })

  it("finds the live properties a view leaves out and the deleted ones", () => {
    expect(hiddenPropertiesOf({ id: "v", visible: ["title", "a"] }, schema).map((p) => p.id)).toEqual(["b", "d"])
    expect(deletedPropertiesOf(schema).map((p) => p.id)).toEqual(["c"])
  })

  it("moves an id to an index of the result", () => {
    expect(moveId(["t", "a", "b", "c"], "a", 2)).toEqual(["t", "b", "a", "c"])
    expect(moveId(["t", "a", "b", "c"], "c", 1)).toEqual(["t", "c", "a", "b"])
    expect(moveId(["t", "a"], "a", 9)).toEqual(["t", "a"])
  })

  it("moves an id after another in a stored list and keeps the ids the view does not show", () => {
    expect(moveAfter(["t", "a", "old", "b"], "a", "b")).toEqual(["t", "old", "b", "a"])
    expect(moveAfter(["t", "a", "old", "b"], "b", null)).toEqual(["b", "t", "a", "old"])
  })
})

describe("column drag", () => {
  const widths = [280, 200, 200, 200]

  it("counts the other columns whose middle lies left of the pointer", () => {
    expect(reorderTarget(widths, 1, 10, 1)).toBe(1)
    expect(reorderTarget(widths, 1, 500, 1)).toBe(2)
    expect(reorderTarget(widths, 1, 900, 1)).toBe(3)
    expect(reorderTarget(widths, 3, 0, 1)).toBe(1)
  })

  it("places the slot at the left edge of the column it goes before", () => {
    expect(slotLeft(widths, 1, 1)).toBe(280)
    expect(slotLeft(widths, 1, 3)).toBe(680)
    expect(slotLeft(widths, 3, 2)).toBe(480)
  })

  it("keeps a width at 60 or more", () => {
    expect(clampWidth(12)).toBe(60)
    expect(clampWidth(130.6)).toBe(131)
  })
})

describe("labels and types", () => {
  it("offers the 12 types other than title", () => {
    expect(TYPE_CHOICES).toHaveLength(12)
    expect(TYPE_CHOICES).not.toContain("title")
  })

  it("names a calculation key from its id", () => {
    expect(calcLabelKey("count_not_empty")).toBe("DatabaseCalcCountNotEmpty")
    expect(calcLabelKey("sum")).toBe("DatabaseCalcSum")
  })

  it("reads the calculations and first condition of a type", () => {
    const number: Property = { id: "n", type: "number" }
    const check: Property = { id: "c", type: "check" }
    expect(calculationsFor(number)).toContain("sum")
    expect(calculationsFor(check)).toEqual(["count_all", "checked", "unchecked", "percent_checked"])
    expect(firstCondition(number)).toBe("is")
    expect(firstCondition({ id: "x", type: "from-the-future" })).toBeNull()
  })

  it("numbers a copy with the first free number", () => {
    expect(copyName("Budget", ["Name", "Budget"])).toBe("Budget (1)")
    expect(copyName("Budget", ["Budget", "budget (1)", "Budget (3)"])).toBe("Budget (2)")
    expect(copyName("Budget (1)", ["Budget", "Budget (1)"])).toBe("Budget (2)")
    expect(copyName("Revenue (2025)", ["Revenue (2025)"])).toBe("Revenue (2025) (1)")
    expect(copyName("x".repeat(200), [])).toBe(`${"x".repeat(196)} (1)`)
  })

  it("finds the sort on a property", () => {
    const view: View = { id: "v", sorts: [{ kind: "item", item: { id: "s1", propertyId: "a", direction: "asc" } }, { kind: "raw", json: {} }] }
    expect(sortOn(view, "a")?.id).toBe("s1")
    expect(sortOn(view, "b")).toBeUndefined()
  })
})
