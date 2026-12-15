import { describe, expect, it } from "vitest"

import { decodeSchema, type Property } from "../model/schema"
import {
  afterIdFor,
  carryValue,
  conditionLabelKey,
  dayOffsetText,
  daysOf,
  filterSummary,
  newFilterOf,
  parseDayText,
  parseNumberText,
  pickableProperties,
  rangeValueOf,
  sortDropIndex,
  usablePropertyOf,
  valueKindOf,
} from "./filter-model"

const NAMES: Record<string, string> = {
  DatabaseConditionIs: "Is",
  DatabaseConditionContains: "Contains",
  DatabaseConditionGt: "Greater than",
  DatabaseConditionIsEmpty: "Is empty",
  DatabaseConditionBetween: "Between",
  DatabaseChecked: "Checked",
  DatabaseUnchecked: "Not checked",
  DatabaseFilterRange: "{start} to {end}",
}
const t = (_ns: string, key: string, params?: Record<string, string | number>) =>
  (NAMES[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ""))

const number: Property = { id: "qty", name: "Pages", type: "number" }
const select: Property = {
  id: "st",
  name: "Status",
  type: "select",
  config: {
    options: [
      { kind: "item", item: { id: "o1", name: "Reading" } },
      { kind: "item", item: { id: "o2", name: "Done" } },
      { kind: "item", item: { id: "o3", name: "Gone", deleted: true } },
    ],
  },
}
const date: Property = { id: "when", name: "Started", type: "date" }

describe("valueKindOf", () => {
  it("follows the type, and takes no value for the empty conditions", () => {
    expect(valueKindOf({ id: "a", type: "title" }, "contains")).toBe("text")
    expect(valueKindOf({ id: "a", type: "url" }, "starts_with")).toBe("text")
    expect(valueKindOf(number, "gt")).toBe("number")
    expect(valueKindOf(select, "is")).toBe("options")
    expect(valueKindOf({ id: "m", type: "multi" }, "contains")).toBe("options")
    expect(valueKindOf(date, "before")).toBe("day")
    expect(valueKindOf(date, "between")).toBe("range")
    expect(valueKindOf({ id: "c", type: "created" }, "is")).toBe("day")
    expect(valueKindOf({ id: "k", type: "check" }, "is")).toBe("check")
    expect(valueKindOf(number, "is_empty")).toBe("none")
    expect(valueKindOf(select, "is_not_empty")).toBe("none")
  })
})

describe("conditions", () => {
  it("names a condition's key after its words", () => {
    expect(conditionLabelKey("does_not_contain")).toBe("DatabaseConditionDoesNotContain")
    expect(conditionLabelKey("gt")).toBe("DatabaseConditionGt")
  })

  it("starts a filter on the type's first condition, and a checkbox filter on checked", () => {
    expect(newFilterOf(number)).toEqual({ condition: "is" })
    expect(newFilterOf({ id: "k", type: "check" })).toEqual({ condition: "is", value: true })
    expect(newFilterOf({ id: "x", type: "from-the-future" })).toBeNull()
  })

  it("keeps a value across conditions of one shape and drops it across shapes", () => {
    expect(carryValue(number, "gt", "lt", 4)).toBe(4)
    expect(carryValue(number, "gt", "is_empty", 4)).toBeUndefined()
    expect(carryValue(date, "is", "before", { start: "2026-01-02" })).toEqual({ start: "2026-01-02" })
    expect(carryValue(date, "is", "between", { start: "2026-01-02" })).toBeUndefined()
    expect(carryValue(number, "is", "gt", undefined)).toBeUndefined()
  })
})

describe("typed values", () => {
  it("reads numbers with a comma, and waits on half typed ones", () => {
    expect(parseNumberText("12")).toBe(12)
    expect(parseNumberText("1,5")).toBe(1.5)
    expect(parseNumberText("-")).toBeNull()
    expect(parseNumberText("  ")).toBeNull()
  })

  it("reads a comma before three digits as grouping, not a decimal", () => {
    expect(parseNumberText("1,000")).toBe(1000)
    expect(parseNumberText("-12,345")).toBe(-12345)
    expect(parseNumberText("1,234,567")).toBe(1234567)
    expect(parseNumberText("1,234.5")).toBe(1234.5)
    expect(parseNumberText("0,123")).toBe(0.123)
    expect(parseNumberText("1,50")).toBe(1.5)
  })

  it("names days in local time", () => {
    const evening = new Date(2026, 11, 31, 23, 30)
    expect(dayOffsetText(0, evening)).toBe("2026-12-31")
    expect(dayOffsetText(1, evening)).toBe("2027-01-01")
    expect(dayOffsetText(-7, evening)).toBe("2026-12-24")
  })

  it("accepts only real days", () => {
    expect(parseDayText("2026-12-05")).toBe("2026-12-05")
    expect(parseDayText("2026-02-30")).toBeNull()
    expect(parseDayText("2026-1-5")).toBeNull()
    expect(rangeValueOf("2026-01-01", "2026-01-31")).toEqual({ start: "2026-01-01", end: "2026-01-31" })
    expect(rangeValueOf("2026-02-01", "2026-01-31")).toBeNull()
    expect(daysOf({ start: "2026-01-01", end: "2026-01-02" })).toEqual({ start: "2026-01-01", end: "2026-01-02" })
    expect(daysOf("nope")).toEqual({ start: "", end: "" })
  })
})

describe("filterSummary", () => {
  it("reads as the condition then the value, in lower case", () => {
    expect(filterSummary(number, { id: "f", condition: "gt", value: 4 }, t)).toBe("greater than 4")
    expect(filterSummary(select, { id: "f", condition: "is", value: ["o1", "o2", "o3"] }, t)).toBe("is Reading, Done")
    expect(filterSummary(number, { id: "f", condition: "is_empty" }, t)).toBe("is empty")
    expect(filterSummary(date, { id: "f", condition: "between", value: { start: "2026-01-01", end: "2026-01-31" } }, t)).toBe(
      "between 2026-01-01 to 2026-01-31",
    )
    expect(filterSummary({ id: "k", type: "check" }, { id: "f", condition: "is", value: false }, t)).toBe("is Not checked")
    expect(filterSummary({ id: "t", type: "text" }, { id: "f", condition: "contains" }, t)).toBe("contains")
  })

  it("reads an option without a name as Unnamed", () => {
    const unnamed: Property = { id: "u", type: "select", config: { options: [{ kind: "item", item: { id: "n1", name: " " } }, { kind: "item", item: { id: "n2" } }] } }
    expect(filterSummary(unnamed, { id: "f", condition: "is", value: ["n1", "n2"] }, t)).toBe("is DatabaseOptionUnnamed, DatabaseOptionUnnamed")
  })
})

describe("sort order", () => {
  it("counts the other rows above the pointer", () => {
    const middles = [15, 45, 75]
    expect(sortDropIndex(middles, 0, 10)).toBe(0)
    expect(sortDropIndex(middles, 0, 60)).toBe(1)
    expect(sortDropIndex(middles, 0, 200)).toBe(2)
    expect(sortDropIndex(middles, 2, 10)).toBe(0)
  })

  it("names the sort a moved one goes after", () => {
    expect(afterIdFor(["a", "b", "c"], "a", 0)).toBeNull()
    expect(afterIdFor(["a", "b", "c"], "a", 1)).toBe("b")
    expect(afterIdFor(["a", "b", "c"], "a", 2)).toBe("c")
    expect(afterIdFor(["a", "b", "c"], "c", 0)).toBeNull()
    expect(afterIdFor(["a", "b", "c"], "c", 1)).toBe("a")
  })
})

describe("properties a pill can use", () => {
  const schema = decodeSchema({
    properties: [
      { id: "title", name: "Name", type: "title" },
      { id: "st", name: "Status", type: "select" },
      { id: "old", name: "Old", type: "text", deleted: true },
      { id: "far", name: "Far", type: "from-the-future" },
    ],
    views: [],
  })

  it("leaves out deleted properties and types this build does not know", () => {
    expect(pickableProperties(schema).map((property) => property.id)).toEqual(["title", "st"])
    expect(pickableProperties(schema, true).map((property) => property.id)).toEqual(["st"])
    expect(usablePropertyOf(schema, "st")?.id).toBe("st")
    expect(usablePropertyOf(schema, "old")).toBeUndefined()
    expect(usablePropertyOf(schema, "far")).toBeUndefined()
    expect(usablePropertyOf(schema, "missing")).toBeUndefined()
    expect(usablePropertyOf(schema, undefined)).toBeUndefined()
  })
})
