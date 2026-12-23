import { describe, expect, it } from "vitest"

import { decodeSchema, type Property } from "../model/schema"
import { canGroupBoard, groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { boardColumns, groupTakesCards } from "./board-layout"

const group = (key: string, count = 0): ViewGroupResult => ({ key, value: null, rows: Array.from({ length: count }, () => ({}) as never), calcs: {} })
const options = (...ids: string[]) => ({ options: ids.map((id) => ({ kind: "item" as const, item: { id, deleted: id.startsWith("gone") } })) })
const select: Property = { id: "st", type: "select", config: options("o1", "o2", "gone") }
const status: Property = { id: "s", type: "status", config: options("todo", "done") }
const check: Property = { id: "ok", type: "check" }

describe("boardColumns", () => {
  it("keeps the engine's order and drops the group of everything", () => {
    expect(boardColumns([group("none"), group("opt:o1", 2), group("opt:o2")], select).map((column) => column.key)).toEqual(["none", "opt:o1", "opt:o2"])
    expect(boardColumns([group("all", 3)], select)).toEqual([])
  })

  it("shows No value for a Select always, and for a Status only when it holds cards", () => {
    expect(boardColumns([group("none"), group("opt:todo")], status).map((column) => column.key)).toEqual(["opt:todo"])
    expect(boardColumns([group("none", 1), group("opt:todo")], status).map((column) => column.key)).toEqual(["none", "opt:todo"])
    expect(boardColumns([group("none"), group("opt:o1")], select).map((column) => column.key)).toEqual(["none", "opt:o1"])
  })

  it("leaves hidden columns out", () => {
    expect(boardColumns([group("check:true"), group("check:false")], check, new Set(["check:true"])).map((column) => column.key)).toEqual(["check:false"])
  })

  it("keeps a deleted or unknown option's cards but takes none there", () => {
    const columns = boardColumns([group("opt:o1"), group("opt:gone", 1), group("opt:orphan", 1)], select)
    expect(columns.map((column) => [column.key, column.takesCards])).toEqual([
      ["opt:o1", true],
      ["opt:gone", false],
      ["opt:orphan", false],
    ])
  })
})

describe("groupTakesCards", () => {
  it("takes cards in No value, a live option and either box state", () => {
    expect(groupTakesCards(select, "none")).toBe(true)
    expect(groupTakesCards(select, "opt:o2")).toBe(true)
    expect(groupTakesCards(check, "check:true")).toBe(true)
    expect(groupTakesCards(select, "check:true")).toBe(false)
  })
})

describe("the board's group property", () => {
  const schemaWith = (properties: unknown[], group?: string) =>
    decodeSchema({
      id: "db",
      title: "T",
      placement: "inline",
      hostNoteId: "h",
      isLive: true,
      properties: [{ id: "title", name: "Name", type: "title" }, ...properties],
      views: [{ id: "v", name: "V", layout: "board", order: "a", ...(group ? { group: { propertyId: group } } : {}) }],
      createdAt: "2026-12-05T08:00:00.0000000+00:00",
      updatedAt: "2026-12-05T08:00:00.0000000+00:00",
    } as never)
  const viewOf = (schema: ReturnType<typeof schemaWith>) => {
    const element = schema.views[0]
    if (element.kind !== "item") throw new Error("no view")
    return element.item
  }

  it("is Select, Status or Checkbox only", () => {
    expect(canGroupBoard({ id: "m", type: "multi" })).toBe(false)
    expect(canGroupBoard({ id: "n", type: "number" })).toBe(false)
    expect(canGroupBoard(check)).toBe(true)
    const multi = schemaWith([{ id: "m", name: "Tags", type: "multi" }], "m")
    expect(groupPropertyOf(viewOf(multi), multi)).toBeUndefined()
  })

  const fallback = (schema: ReturnType<typeof schemaWith>) => groupPropertyOf(viewOf(schema), schema)

  it("falls back to the first Status, then Select, then Checkbox", () => {
    expect(fallback(schemaWith([{ id: "ok", name: "Done", type: "check" }, { id: "st", name: "Kind", type: "select" }, { id: "s", name: "Status", type: "status" }]))?.id).toBe("s")
    expect(fallback(schemaWith([{ id: "ok", name: "Done", type: "check" }, { id: "st", name: "Kind", type: "select" }]))?.id).toBe("st")
    expect(fallback(schemaWith([{ id: "ok", name: "Done", type: "check" }]))?.id).toBe("ok")
    expect(fallback(schemaWith([{ id: "x", name: "Text", type: "text" }]))).toBeUndefined()
    expect(fallback(schemaWith([{ id: "s", name: "Status", type: "status", deleted: true }]))).toBeUndefined()
  })
})
