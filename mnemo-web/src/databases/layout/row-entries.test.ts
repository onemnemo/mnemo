import { expect, it } from "vitest"

import { runView, type ViewGroupResult } from "../view/engine"
import { makeRow, schemaOf, viewOf } from "../view/test-support"
import { dragItemsOf, entriesOf } from "./row-entries"

const groups = (grouped: boolean): readonly ViewGroupResult[] => {
  const schema = schemaOf(grouped ? { group: { propertyId: "ck" } } : {})
  const rows = [makeRow("a", { values: { ck: { t: "check", v: true } } }), makeRow("b")]
  return runView({ schema, view: viewOf(schema), rows, search: "", zone: "UTC", locale: "en", hideEmptyDefault: false }).groups
}
const NONE: ReadonlySet<string> = new Set()

it("lists the rows and the lines after them without a group header", () => {
  const entries = entriesOf(groups(false), NONE, { newLine: true, footer: true })

  expect(entries.map((entry) => entry.kind)).toEqual(["row", "row", "new", "footer"])
  expect(dragItemsOf(entries)).toEqual([
    { kind: "row", id: "a", groupKey: "all" },
    { kind: "row", id: "b", groupKey: "all" },
    { kind: "edge" },
    { kind: "edge" },
  ])
})

it("shows only the header of a collapsed group", () => {
  const [first, second] = groups(true)
  const entries = entriesOf([first, second], new Set([first.key]), { newLine: true, footer: false })

  expect(entries.map((entry) => entry.key)).toEqual([`g:${first.key}`, `g:${second.key}`, `${second.key}:${second.rows[0].noteId}`, `n:${second.key}`])
  expect(dragItemsOf(entries)[0]).toEqual({ kind: "group", key: first.key })
})
