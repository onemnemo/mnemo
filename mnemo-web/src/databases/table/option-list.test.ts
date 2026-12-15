import { describe, expect, it } from "vitest"

import type { Property, SelectOption } from "../model/schema"
import { addedOptionId, colorOf, matchOptions, MAX_SHOWN, moveTarget, nameToCreate, nextColor, statusDefaultId } from "./option-list"

const property = (type: string, options: SelectOption[], extra: { default?: string } = {}): Property => ({
  id: "p",
  name: "P",
  type,
  config: { ...extra, options: options.map((item) => ({ kind: "item" as const, item })) },
})

const select = property("select", [
  { id: "a", name: "Apple" },
  { id: "x", name: "Gone", deleted: true },
  { id: "b", name: "Banana" },
  { id: "c", name: "cherry" },
])

const status = property("status", [
  { id: "done", name: "Done", group: "done" },
  { id: "todo1", name: "Not started", group: "todo" },
  { id: "doing", name: "In progress", group: "doing" },
  { id: "todo2", name: "Later", group: "todo" },
])

describe("matchOptions", () => {
  it("lists live options that hold the query, ignoring case", () => {
    expect(matchOptions(select, "").shown.map((option) => option.id)).toEqual(["a", "b", "c"])
    expect(matchOptions(select, " AN ").shown.map((option) => option.id)).toEqual(["b"])
    expect(matchOptions(select, "gone").shown).toEqual([])
  })

  it("puts status options in group order and keeps their order inside a group", () => {
    expect(matchOptions(status, "").shown.map((option) => option.id)).toEqual(["todo1", "todo2", "doing", "done"])
  })

  it("draws at most a hundred and says how many matched", () => {
    const many = property(
      "select",
      Array.from({ length: 150 }, (_, index) => ({ id: `o${String(index)}`, name: `Option ${String(index)}` })),
    )
    const result = matchOptions(many, "option")
    expect(result.shown).toHaveLength(MAX_SHOWN)
    expect(result.total).toBe(150)
  })
})

describe("nameToCreate", () => {
  it("offers a name no live option has", () => {
    expect(nameToCreate(select, " Plum ")).toBe("Plum")
    expect(nameToCreate(select, "apple")).toBeNull()
    expect(nameToCreate(select, "Gone")).toBe("Gone")
    expect(nameToCreate(select, "  ")).toBeNull()
  })

  it("never offers one for status, as Notion does not", () => {
    expect(nameToCreate(status, "Blocked")).toBeNull()
  })
})

describe("colours", () => {
  it("rotates through the colours by the number of options", () => {
    expect(nextColor(property("select", []))).toBe("red")
    expect(nextColor(select)).toBe("blue")
  })

  it("ticks Default for no colour, grey and colours this build does not know", () => {
    expect(colorOf({ id: "a" })).toBe("none")
    expect(colorOf({ id: "a", color: "grey" })).toBe("none")
    expect(colorOf({ id: "a", color: "brown" })).toBe("none")
    expect(colorOf({ id: "a", color: "teal" })).toBe("teal")
  })
})

describe("addedOptionId", () => {
  it("finds the option the host added", () => {
    const after = property("select", [...select.config!.options!.map((element) => (element.kind === "item" ? element.item : { id: "" })), { id: "new", name: "Plum" }])
    expect(addedOptionId(select, after, "Plum")).toBe("new")
    expect(addedOptionId(select, select, "Plum")).toBeNull()
  })

  it("tells two options added at once apart by name", () => {
    const items = select.config!.options!.map((element) => (element.kind === "item" ? element.item : { id: "" }))
    const after = property("select", [...items, { id: "n1", name: "Plum" }, { id: "n2", name: "Pear" }])
    expect(addedOptionId(select, after, "Plum")).toBe("n1")
    expect(addedOptionId(select, after, "Pear")).toBe("n2")
  })
})

describe("moveTarget", () => {
  it("moves past one live neighbour and steps over deleted options", () => {
    expect(moveTarget(select, "b", "up")).toEqual({ afterOptionId: undefined })
    expect(moveTarget(select, "a", "down")).toEqual({ afterOptionId: "b" })
    expect(moveTarget(select, "c", "up")).toEqual({ afterOptionId: "x" })
    expect(moveTarget(select, "a", "up")).toBeNull()
    expect(moveTarget(select, "c", "down")).toBeNull()
  })

  it("moves a status option only among its own group", () => {
    expect(moveTarget(status, "todo2", "up")).toEqual({ afterOptionId: "done" })
    expect(moveTarget(status, "todo1", "down")).toEqual({ afterOptionId: "todo2" })
    expect(moveTarget(status, "doing", "up")).toBeNull()
    expect(moveTarget(status, "todo2", "down")).toBeNull()
  })
})

describe("statusDefaultId", () => {
  it("is the stored default while it is live, else the first live to-do", () => {
    expect(statusDefaultId(status)).toBe("todo1")
    expect(statusDefaultId({ ...status, config: { ...status.config, default: "doing" } })).toBe("doing")
    expect(statusDefaultId({ ...status, config: { ...status.config, default: "missing" } })).toBe("todo1")
  })
})
