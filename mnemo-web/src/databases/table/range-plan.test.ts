import { describe, expect, it } from "vitest"

import type { DatabaseRow } from "../api"
import type { Property } from "../model/schema"
import { planClear, planFill, planPaste, rangeCopy, type PlanInput } from "./range-plan"

const properties: Property[] = [
  { id: "title", type: "title" },
  { id: "qty", type: "number" },
  { id: "note", type: "text" },
  { id: "made", type: "created_time" },
] as Property[]

const row = (n: number, values: DatabaseRow["values"] = {}): DatabaseRow => ({ noteId: `r${String(n)}`, title: `T${String(n)}`, values }) as DatabaseRow
const rows = [row(1, { qty: { kind: "number", value: 4 } }), row(2), row(3, { note: { kind: "text", tag: "text", value: "x" } })]
const input: PlanInput = {
  databaseId: "db",
  checkWords: { yes: "Yes", no: "No" },
  rowIds: rows.map((r) => r.noteId),
  columnIds: properties.map((p) => p.id),
  rowOf: (id) => rows.find((r) => r.noteId === id),
  propertyOf: (id) => properties.find((p) => p.id === id),
  locale: "en",
}
const range = (rowFrom: number, rowTo: number, columnFrom: number, columnTo: number) => ({ rowFrom, rowTo, columnFrom, columnTo })

describe("planPaste", () => {
  it("puts a block in once at the top left and counts what does not fit", () => {
    const plan = planPaste([["7", "hi"], ["x", "yo"]], range(0, 0, 1, 1), input)
    expect(plan.writes).toEqual([{ noteId: "r1", set: { qty: { kind: "number", value: 7 }, note: { kind: "text", tag: "text", value: "hi" } } }, { noteId: "r2", set: { note: { kind: "text", tag: "text", value: "yo" } } }])
    expect(plan.counts).toMatchObject({ written: 3, misfit: 1 })
  })

  it("fills a range with one value and tiles an exact multiple", () => {
    expect(planPaste([["5"]], range(0, 2, 1, 1), input).writes).toHaveLength(3)
    const tiled = planPaste([["1"], ["2"]], range(0, 3, 1, 1), input)
    expect(tiled.writes.map((w) => w.set?.qty)).toEqual([{ kind: "number", value: 1 }, { kind: "number", value: 2 }, { kind: "number", value: 1 }])
    expect(tiled.newRows).toEqual([{ set: { qty: { kind: "number", value: 2 } } }])
  })

  it("makes rows for values past the last shown row, after the last row, and refuses over the cap", () => {
    const plan = planPaste([["a"], ["b"], ["c"]], range(2, 2, 2, 2), input)
    expect(plan.newRows).toEqual([{ set: { note: { kind: "text", tag: "text", value: "b" } } }, { set: { note: { kind: "text", tag: "text", value: "c" } } }])
    expect(plan.afterRowId).toBe("r3")
    const many = Array.from({ length: 1010 }, () => ["z"])
    expect(planPaste(many, range(0, 0, 2, 2), input)).toMatchObject({ writes: [], newRows: [], counts: { tooManyRows: true } })
  })

  it("drops columns past the last one and skips read only columns and an empty value clears", () => {
    const plan = planPaste([["", "a", "b"]], range(0, 0, 2, 2), input)
    expect(plan.counts.columnsDropped).toBe(1)
    expect(plan.counts.readOnly).toBe(1)
    expect(plan.writes).toEqual([{ noteId: "r1", clear: ["note"] }])
  })

  it("writes a title column text as the title", () => {
    expect(planPaste([["New"]], range(1, 1, 0, 0), input).writes).toEqual([{ noteId: "r2", title: "New" }])
  })
})

describe("planClear", () => {
  it("clears set cells and leaves titles unless the range is the title column alone", () => {
    expect(planClear(range(0, 2, 0, 2), input, "title").writes).toEqual([{ noteId: "r1", clear: ["qty"] }, { noteId: "r3", clear: ["note"] }])
    expect(planClear(range(0, 1, 0, 0), input, "title").writes).toEqual([{ noteId: "r1", title: "" }, { noteId: "r2", title: "" }])
  })

  it("writes a row that two groups show once", () => {
    const plan = planClear(range(0, 1, 1, 1), { ...input, rowIds: ["r1", "r1"] }, "title")
    expect(plan.writes).toEqual([{ noteId: "r1", clear: ["qty"] }])
    expect(plan.counts.written).toBe(1)
  })

  it("counts a read only column", () => {
    expect(planClear(range(0, 0, 3, 3), input, "title").counts.readOnly).toBe(1)
  })
})

describe("planFill", () => {
  it("copies the top cell of each column down a range", () => {
    const plan = planFill(range(0, 2, 1, 1), input)
    expect(plan.writes).toEqual([{ noteId: "r2", set: { qty: { kind: "number", value: 4 } } }, { noteId: "r3", set: { qty: { kind: "number", value: 4 } } }])
  })

  it("fills a one row range from the row above and does nothing on the first row", () => {
    expect(planFill(range(1, 1, 1, 1), input).writes).toEqual([{ noteId: "r2", set: { qty: { kind: "number", value: 4 } } }])
    expect(planFill(range(0, 0, 1, 1), input).writes).toEqual([])
  })

  it("clears the cells below an empty source cell and copies a title", () => {
    expect(planFill(range(1, 2, 2, 2), input).writes).toEqual([{ noteId: "r3", clear: ["note"] }])
    expect(planFill(range(0, 1, 0, 0), input).writes).toEqual([{ noteId: "r2", title: "T1" }])
  })
})

describe("rangeCopy", () => {
  it("takes the text of every cell and the stored value of the ones a paste may write back", () => {
    const copied = rangeCopy(range(0, 1, 0, 2), input)
    expect(copied.columns.map((column) => column.propertyId)).toEqual(["title", "qty", "note"])
    expect(copied.rows).toEqual([
      [{ text: "T1" }, { text: "4", cell: { t: "number", v: 4 } }, { text: "", cell: null }],
      [{ text: "T2" }, { text: "", cell: null }, { text: "", cell: null }],
    ])
  })
})

describe("a copy pasted back", () => {
  it("writes the stored cells, not the text that shows them", () => {
    const copied = rangeCopy(range(0, 0, 1, 1), input)
    const shown = { ...copied, rows: [[{ ...copied.rows[0][0], text: "rounded" }]] }
    expect(planPaste([["rounded"]], range(1, 1, 1, 1), input, shown).writes).toEqual([{ noteId: "r2", set: { qty: { kind: "number", value: 4 } } }])
  })
})
