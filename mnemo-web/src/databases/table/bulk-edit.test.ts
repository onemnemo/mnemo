import { describe, expect, it } from "vitest"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { bulkAnswer, planBulk, sharedCell } from "./bulk-edit"

const row = (id: string, values: DatabaseRow["values"] = {}): DatabaseRow => ({ noteId: id, title: id, values }) as DatabaseRow
const check = { id: "c", type: "check" } as Property
const multi = { id: "m", type: "multi" } as Property
const text = { id: "t", type: "text" } as Property

describe("planBulk", () => {
  it("sets or clears one property on every row", () => {
    const rows = [row("a"), row("b")]
    expect(planBulk(rows, text, { kind: "set", cell: { kind: "text", tag: "text", value: "x" } }).writes).toEqual([
      { noteId: "a", set: { t: { kind: "text", tag: "text", value: "x" } } },
      { noteId: "b", set: { t: { kind: "text", tag: "text", value: "x" } } },
    ])
    expect(planBulk(rows, text, { kind: "set", cell: null }).writes).toEqual([{ noteId: "a", clear: ["t"] }, { noteId: "b", clear: ["t"] }])
  })

  it("ticks every row, and unticks them when all are ticked", () => {
    const some = [row("a", { c: { kind: "check", value: true } }), row("b")]
    expect(planBulk(some, check, { kind: "check" }).writes.map((w) => w.set?.c)).toEqual([{ kind: "check", value: true }, { kind: "check", value: true }])
    const all = [row("a", { c: { kind: "check", value: true } })]
    expect(planBulk(all, check, { kind: "check" }).writes[0].set?.c).toEqual({ kind: "check", value: false })
  })

  it("adds an option to the rows that lack it and takes it off the rows that hold it", () => {
    const rows = [row("a", { m: { kind: "multi", optionIds: ["o1"] } }), row("b", { m: { kind: "multi", optionIds: ["o2"] } })]
    expect(planBulk(rows, multi, { kind: "multi", optionId: "o1", add: true }).writes).toEqual([{ noteId: "b", set: { m: { kind: "multi", optionIds: ["o2", "o1"] } } }])
    expect(planBulk(rows, multi, { kind: "multi", optionId: "o1", add: false }).writes).toEqual([{ noteId: "a", clear: ["m"] }])
  })
})

describe("sharedCell", () => {
  it("is the common value, or undefined when rows differ", () => {
    const same = [row("a", { t: { kind: "text", tag: "text", value: "x" } }), row("b", { t: { kind: "text", tag: "text", value: "x" } })]
    expect(sharedCell(same, text)).toEqual({ kind: "text", tag: "text", value: "x" })
    expect(sharedCell([row("a"), row("b", { t: { kind: "text", tag: "text", value: "x" } })], text)).toBeUndefined()
    expect(sharedCell([row("a"), row("b")], text)).toBeNull()
  })
})

describe("bulkAnswer", () => {
  it("writes nothing for a cancel, an unchanged answer, or an empty answer over a field that opened empty", () => {
    expect(bulkAnswer(null, "x")).toBe("skip")
    expect(bulkAnswer("x", "x")).toBe("skip")
    expect(bulkAnswer("", "")).toBe("skip")
    expect(bulkAnswer("  ", "")).toBe("skip")
  })

  it("writes a new value, and an empty answer over a shared value", () => {
    expect(bulkAnswer("y", "x")).toBe("write")
    expect(bulkAnswer("", "x")).toBe("write")
    expect(bulkAnswer("y", "")).toBe("write")
  })
})
